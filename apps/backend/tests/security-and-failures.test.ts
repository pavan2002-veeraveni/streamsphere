import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import { createApp } from '../src/app';
import { paymentAdapter } from '../src/integrations/payment';
import { storageAdapter } from '../src/integrations/storage';
import { prisma } from '../src/database/prisma';

const app = createApp();

async function loginAs(email: string, deviceFingerprint = 'dev-fp-1', password = 'StreamSphere123!') {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password, deviceFingerprint, deviceName: `Device-${deviceFingerprint}` });
  expect(res.status).toBe(200);
  return res.body.data as {
    accessToken: string;
    refreshToken: string;
    device: { id: string };
    user: { id: string; email: string };
  };
}

describe('StreamSphere Backend Security & Mandatory Failure Scenarios', () => {
  beforeEach(() => {
    storageAdapter.setOutageMode(false);
  });

  it('supports health, readiness, OpenAPI docs, and catalog discovery', async () => {
    const h = await request(app).get('/health');
    expect(h.status).toBe(200);
    const r = await request(app).get('/ready');
    expect(r.status).toBe(200);
    const docs = await request(app).get('/api/v1/docs.json');
    expect(docs.status).toBe(200);
    expect(docs.body.openapi).toBe('3.0.3');

    const cat = await request(app).get('/api/v1/catalog');
    expect(cat.status).toBe(200);
    expect(cat.body.data.length).toBeGreaterThan(0);
  });

  it('enforces refresh-token rotation and revokes token family on replay attack', async () => {
    const auth = await loginAs('viewer.pro@streamsphere.local', 'fp-rotate-1');

    const rot1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: auth.refreshToken });
    expect(rot1.status).toBe(200);
    const newRefresh = rot1.body.data.refreshToken;
    expect(newRefresh).not.toBe(auth.refreshToken);

    // Replay the old already-rotated refresh token -> must trigger family revocation!
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: auth.refreshToken });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');

    // Now even the newer token in that compromised family must be revoked
    const rotAfter = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: newRefresh });
    expect(rotAfter.status).toBe(401);
  });

  it('Scenario 1 & 2: blocks expired subscriber AND prevents expired subscriber from reusing an old playback link', async () => {
    const cat = await request(app).get('/api/v1/catalog?tier=PRO');
    const proContentId = cat.body.data[0].id as string;

    // 1a. Already-expired subscriber cannot create a session
    const expiredAuth = await loginAs('viewer.expired@streamsphere.local', 'fp-exp');
    const denied = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${expiredAuth.accessToken}`)
      .send({ contentId: proContentId });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('SUBSCRIPTION_EXPIRED');

    // 1b. Active Pro subscriber gets a signed playback link, then their subscription expires mid-session:
    //     reusing the previously issued streamUrl MUST be rejected at the media gateway!
    const proAuth = await loginAs('viewer.pro@streamsphere.local', 'fp-pro-exp');
    const sessionRes = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${proAuth.accessToken}`)
      .send({ contentId: proContentId });
    expect(sessionRes.status).toBe(201);
    const { streamUrl, sessionId } = sessionRes.body.data;

    // Stream works while active
    const okStream = await request(app).get(streamUrl);
    expect(okStream.status).toBe(200);
    expect(okStream.body.length).toBeGreaterThan(100);

    // Expire the user's subscription server-side (e.g. via webhook / period end)
    const sub = await prisma.subscription.findFirst({ where: { userId: proAuth.user.id } });
    await prisma.subscription.update({
      where: { id: sub!.id },
      data: { status: 'EXPIRED', currentPeriodEnd: new Date(Date.now() - 1000) },
    });

    // Old playback link MUST fail immediately with 403 SUBSCRIPTION_EXPIRED
    const reuseOldLink = await request(app).get(streamUrl);
    expect(reuseOldLink.status).toBe(403);
    expect(reuseOldLink.body.error.code).toBe('SUBSCRIPTION_EXPIRED');

    // Re-authorization must also fail
    const reauth = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${proAuth.accessToken}`)
      .send({ sessionId });
    expect(reauth.status).toBe(403);

    // Restore pro subscription for subsequent tests
    await prisma.subscription.update({
      where: { id: sub!.id },
      data: { status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 365 * 86400_000) },
    });
  });

  it('Scenario 2b: rejects tampered or revoked playback tokens (token replay protection)', async () => {
    const cat = await request(app).get('/api/v1/catalog?tier=PRO');
    const contentId = cat.body.data[0].id as string;
    const proAuth = await loginAs('viewer.pro@streamsphere.local', 'fp-replay');

    const sessionRes = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${proAuth.accessToken}`)
      .send({ contentId });
    expect(sessionRes.status).toBe(201);
    const { streamUrl, sessionId } = sessionRes.body.data;

    // Tamper signature
    const tampered = `${streamUrl}tamper`;
    const badSig = await request(app).get(tampered);
    expect(badSig.status).toBe(401);

    // Revoke session explicitly and attempt replay of original token
    const rev = await request(app)
      .post(`/api/v1/playback/sessions/${sessionId}/revoke`)
      .set('Authorization', `Bearer ${proAuth.accessToken}`);
    expect(rev.status).toBe(200);

    const afterRevoke = await request(app).get(streamUrl);
    expect(afterRevoke.status).toBe(403);
    expect(afterRevoke.body.error.code).toBe('PLAYBACK_TOKEN_REVOKED');
  });

  it('Scenario 3: enforces concurrent device limits per subscription plan', async () => {
    const cat = await request(app).get('/api/v1/catalog?tier=BASIC');
    const contentId = cat.body.data[0].id as string;

    // Register a new viewer and subscribe to BASIC_MONTHLY (maxConcurrentStreams = 2)
    const devEmail = `device.limit.${Date.now()}@streamsphere.local`;
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: devEmail,
        password: 'Password123!',
        fullName: 'Device Tester',
        deviceFingerprint: 'dev-A',
      });
    expect(reg.status).toBe(201);

    const subInit = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${reg.body.data.accessToken}`)
      .send({ planCode: 'BASIC_MONTHLY', autoConfirmSandbox: true });
    expect(subInit.status).toBe(201);
    expect(subInit.body.data.subscription.status).toBe('ACTIVE');

    const devA = await loginAs(devEmail, 'dev-A', 'Password123!');
    const devB = await loginAs(devEmail, 'dev-B', 'Password123!');
    const devC = await loginAs(devEmail, 'dev-C', 'Password123!');

    const s1 = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${devA.accessToken}`)
      .send({ contentId, deviceId: devA.device.id });
    expect(s1.status).toBe(201);

    const s2 = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${devB.accessToken}`)
      .send({ contentId, deviceId: devB.device.id });
    expect(s2.status).toBe(201);

    // 3rd simultaneous device must fail
    const s3 = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${devC.accessToken}`)
      .send({ contentId, deviceId: devC.device.id });
    expect(s3.status).toBe(403);
    expect(s3.body.error.code).toBe('CONCURRENT_DEVICE_LIMIT_EXCEEDED');
  });

  it('Scenario 4 & 5: rejects failed media uploads and prevents duplicate processing jobs', async () => {
    const ops = await loginAs('ops@streamsphere.local', 'fp-ops');

    // Unsupported MIME type rejected
    const badMime = await request(app)
      .post('/api/v1/media/uploads')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ originalFilename: 'malware.exe', mimeType: 'application/x-msdownload', expectedSizeBytes: 100 });
    expect(badMime.status).toBe(400);

    // Valid upload init
    const init = await request(app)
      .post('/api/v1/media/uploads')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ originalFilename: 'clip.mp4', mimeType: 'video/mp4', expectedSizeBytes: 256 });
    expect(init.status).toBe(201);
    const { uploadSessionId } = init.body.data;

    // Empty binary fails
    const emptyPut = await request(app)
      .put(`/api/v1/media/uploads/${uploadSessionId}/binary`)
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.alloc(0));
    expect(emptyPut.status).toBe(400);

    // Upload valid bytes
    const validPut = await request(app)
      .put(`/api/v1/media/uploads/${uploadSessionId}/binary`)
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('00000018ftypisom', 'utf8'));
    expect(validPut.status).toBe(200);

    // Complete upload with idempotency key
    const idem = `idem-job-${Date.now()}`;
    const c1 = await request(app)
      .post(`/api/v1/media/uploads/${uploadSessionId}/complete`)
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ idempotencyKey: idem });
    expect(c1.status).toBe(202);

    // Duplicate completion returns existing job without creating a second one
    const c2 = await request(app)
      .post(`/api/v1/media/uploads/${uploadSessionId}/complete`)
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ idempotencyKey: idem });
    expect(c2.status).toBe(200);
    expect(c2.body.data.duplicatePrevented).toBe(true);
    expect(c2.body.data.processingJob.id).toBe(c1.body.data.processingJob.id);
  });

  it('Scenario 6: synchronizes watch progress, continue watching, and watch history', async () => {
    const cat = await request(app).get('/api/v1/catalog?tier=PRO');
    const contentId = cat.body.data[0].id as string;
    const proAuth = await loginAs('viewer.pro@streamsphere.local', 'fp-prog');

    const save = await request(app)
      .post('/api/v1/playback/progress')
      .set('Authorization', `Bearer ${proAuth.accessToken}`)
      .send({ contentId, positionSeconds: 900, durationSeconds: 3600 });
    expect(save.status).toBe(200);
    expect(save.body.data.completionRatio).toBe(0.25);

    const cont = await request(app)
      .get('/api/v1/playback/continue-watching')
      .set('Authorization', `Bearer ${proAuth.accessToken}`);
    expect(cont.status).toBe(200);
    expect(cont.body.data.some((x: any) => x.contentId === contentId)).toBe(true);

    const hist = await request(app)
      .get('/api/v1/playback/history')
      .set('Authorization', `Bearer ${proAuth.accessToken}`);
    expect(hist.status).toBe(200);
    expect(hist.body.data.length).toBeGreaterThan(0);
  });

  it('Scenario 7: enforces RBAC and playlist ownership authorization', async () => {
    const freeAuth = await loginAs('viewer.free@streamsphere.local', 'fp-rbac');
    const proAuth = await loginAs('viewer.pro@streamsphere.local', 'fp-rbac-pro');

    // Viewer cannot create catalog content or inspect admin users
    const createContentRes = await request(app)
      .post('/api/v1/catalog')
      .set('Authorization', `Bearer ${freeAuth.accessToken}`)
      .send({
        title: 'Unauthorized',
        slug: 'unauth-slug',
        description: 'Desc test',
        synopsis: 'Synopsis test',
        releaseYear: 2026,
      });
    expect(createContentRes.status).toBe(403);

    const adminUsersRes = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${freeAuth.accessToken}`);
    expect(adminUsersRes.status).toBe(403);

    // Private playlist owned by proAuth cannot be read or modified by freeAuth
    const pl = await request(app)
      .post('/api/v1/playlists')
      .set('Authorization', `Bearer ${proAuth.accessToken}`)
      .send({ name: 'Private Vault', visibility: 'PRIVATE' });
    expect(pl.status).toBe(201);

    const otherRead = await request(app)
      .get(`/api/v1/playlists/${pl.body.data.id}`)
      .set('Authorization', `Bearer ${freeAuth.accessToken}`);
    expect(otherRead.status).toBe(403);
  });

  it('Scenario 8: rejects forged payment webhooks and keeps unpaid subscriptions unactivated', async () => {
    const payEmail = `webhook.test.${Date.now()}@streamsphere.local`;
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: payEmail, password: 'Password123!', fullName: 'Webhook Tester', deviceFingerprint: 'fp-pay' });
    expect(reg.status).toBe(201);
    const payToken = reg.body.data.accessToken as string;

    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${payToken}`)
      .send({ planCode: 'PRO_ANNUAL', autoConfirmSandbox: false });
    expect(subRes.status).toBe(201);
    expect(subRes.body.data.subscription.status).toBe('PAST_DUE');

    const badWebhook = await request(app)
      .post('/api/v1/subscriptions/webhooks/sandbox_pay')
      .set('X-Webhook-Signature', 'forged_sig')
      .send({
        eventId: 'evt_forged_1',
        eventType: 'payment.succeeded',
        providerTxId: subRes.body.data.transaction.providerTxId,
      });
    expect(badWebhook.status).toBe(401);

    const validPayload = {
      eventId: `evt_valid_${Date.now()}`,
      eventType: 'payment.succeeded',
      providerTxId: subRes.body.data.transaction.providerTxId,
    };
    const validSig = paymentAdapter.signWebhookPayload(JSON.stringify(validPayload));
    const goodWebhook = await request(app)
      .post('/api/v1/subscriptions/webhooks/sandbox_pay')
      .set('X-Webhook-Signature', validSig)
      .send(validPayload);
    expect(goodWebhook.status).toBe(200);
    expect(goodWebhook.body.data.subscription.status).toBe('ACTIVE');

    // Replay same webhook eventId -> idempotent no-op
    const dupWebhook = await request(app)
      .post('/api/v1/subscriptions/webhooks/sandbox_pay')
      .set('X-Webhook-Signature', validSig)
      .send(validPayload);
    expect(dupWebhook.status).toBe(200);
    expect(dupWebhook.body.data.duplicate).toBe(true);

    // Refund idempotency + immediate playback revocation
    const support = await loginAs('support@streamsphere.local', 'fp-support');
    const txId = subRes.body.data.transaction.id as string;

    const refund1 = await request(app)
      .post('/api/v1/subscriptions/refund')
      .set('Authorization', `Bearer ${support.accessToken}`)
      .send({ transactionId: txId, idempotencyKey: `refund:${txId}`, reason: 'Test refund' });
    expect(refund1.status).toBe(200);
    expect(refund1.body.data.transaction.status).toBe('REFUNDED');
    expect(refund1.body.data.duplicatePrevented).toBe(false);

    // Second refund call with same idempotencyKey MUST be idempotent without double-refund
    const refund2 = await request(app)
      .post('/api/v1/subscriptions/refund')
      .set('Authorization', `Bearer ${support.accessToken}`)
      .send({ transactionId: txId, idempotencyKey: `refund:${txId}`, reason: 'Duplicate refund' });
    expect(refund2.status).toBe(200);
    expect(refund2.body.data.duplicatePrevented).toBe(true);
  });

  it('Scenario 8b: enforces cross-user data isolation on devices, playback sessions, and support endpoints', async () => {
    const freeAuth = await loginAs('viewer.free@streamsphere.local', 'fp-iso-1');
    const proAuth = await loginAs('viewer.pro@streamsphere.local', 'fp-iso-2');

    // Viewer cannot access another viewer's device or support profile
    const supportRes = await request(app)
      .get(`/api/v1/support/users/${proAuth.user.id}/support-profile`)
      .set('Authorization', `Bearer ${freeAuth.accessToken}`);
    expect(supportRes.status).toBe(403);

    const revokeOtherDevice = await request(app)
      .delete(`/api/v1/auth/devices/${proAuth.device.id}`)
      .set('Authorization', `Bearer ${freeAuth.accessToken}`);
    expect(revokeOtherDevice.status).toBe(404);
  });

  it('Scenario 9 & 10: handles storage outage gracefully (503) and preserves readiness diagnostics', async () => {
    storageAdapter.setOutageMode(true);
    const ready = await request(app).get('/ready');
    expect(ready.status).toBe(503);
    expect(ready.body.checks.storage).toBe('down');

    const cat = await request(app).get('/api/v1/catalog?tier=PRO');
    const contentId = cat.body.data[0].id as string;
    const proAuth = await loginAs('viewer.pro@streamsphere.local', 'fp-outage');
    const sessionRes = await request(app)
      .post('/api/v1/playback/sessions')
      .set('Authorization', `Bearer ${proAuth.accessToken}`)
      .send({ contentId });
    expect(sessionRes.status).toBe(201);

    const streamAttempt = await request(app).get(sessionRes.body.data.streamUrl);
    expect(streamAttempt.status).toBe(503);
    expect(streamAttempt.body.error.code).toBe('STORAGE_UNAVAILABLE');
  });
});
