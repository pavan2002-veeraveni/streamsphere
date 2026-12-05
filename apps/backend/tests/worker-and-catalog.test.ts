import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/database/prisma';
import { mediaServiceClient } from '../src/integrations/mediaServiceClient';
import { processMediaJobRecord } from '../src/workers/mediaWorker';

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'StreamSphere123!', deviceFingerprint: `fp-${email}` });
  return res.body.data.accessToken as string;
}

describe('StreamSphere Worker Resilience, Catalog Workflow & Analytics', () => {
  it('handles processing failure cleanly, records JobFailure, and remains idempotent on worker restart', async () => {
    const opsToken = await loginAs('ops@streamsphere.local');
    const init = await request(app)
      .post('/api/v1/media/uploads')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ originalFilename: 'feature.mp4', mimeType: 'video/mp4', expectedSizeBytes: 512 });
    const { uploadSessionId, mediaAssetId } = init.body.data;

    await request(app)
      .put(`/api/v1/media/uploads/${uploadSessionId}/binary`)
      .set('Authorization', `Bearer ${opsToken}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('00000018ftypisom', 'utf8'));

    const complete = await request(app)
      .post(`/api/v1/media/uploads/${uploadSessionId}/complete`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ idempotencyKey: `worker-test-${Date.now()}` });
    const job = complete.body.data.processingJob;

    // Simulate failed transcode (Assessment 12 & 15)
    const spyFail = vi
      .spyOn(mediaServiceClient, 'orchestrateProcessing')
      .mockRejectedValueOnce(new Error('Simulated FFmpeg exit code 137'));

    await expect(
      processMediaJobRecord({
        processingJobId: job.id,
        mediaAssetId,
        storageKey: 'uploads/test-stream.mp4',
        mimeType: 'video/mp4',
        originalFilename: 'feature.mp4',
      }),
    ).rejects.toThrow('Simulated FFmpeg exit code 137');

    const failedJob = await prisma.processingJob.findUnique({ where: { id: job.id }, include: { failures: true } });
    expect(failedJob?.status).toBe('FAILED');
    expect(failedJob?.failures.length).toBe(1);
    spyFail.mockRestore();

    // Retry via API and process successfully upon worker restart
    await request(app)
      .post(`/api/v1/media/processing/${job.id}/retry`)
      .set('Authorization', `Bearer ${opsToken}`);

    const spyOk = vi.spyOn(mediaServiceClient, 'orchestrateProcessing').mockResolvedValueOnce({
      media_asset_id: mediaAssetId,
      status: 'COMPLETED',
      validation: {
        valid: true,
        detected_format: 'mp4',
        file_size_bytes: 512,
        checksum_sha256: 'abc123',
        errors: [],
      },
      metadata: {
        duration_seconds: 120,
        width: 1920,
        height: 1080,
        codec: 'h264',
        bitrate_kbps: 4200,
        extractor: 'python_bmff_fallback',
      },
      thumbnails: [
        {
          storage_key: 'thumbnails/t1.jpg',
          width: 640,
          height: 360,
          timestamp_seconds: 10,
          generator: 'pillow_fallback',
          size_bytes: 4000,
        },
      ],
      renditions: [
        {
          quality_label: '1080p',
          format: 'MP4',
          bitrate_kbps: 4200,
          width: 1920,
          height: 1080,
          storage_key: 'uploads/test-stream.mp4',
        },
      ],
      processing_ms: 14.2,
    });

    await processMediaJobRecord({
      processingJobId: job.id,
      mediaAssetId,
      storageKey: 'uploads/test-stream.mp4',
      mimeType: 'video/mp4',
      originalFilename: 'feature.mp4',
    });

    // Re-running after COMPLETED must be an idempotent no-op
    await processMediaJobRecord({
      processingJobId: job.id,
      mediaAssetId,
      storageKey: 'uploads/test-stream.mp4',
      mimeType: 'video/mp4',
      originalFilename: 'feature.mp4',
    });

    expect(spyOk).toHaveBeenCalledTimes(1);
    const doneJob = await prisma.processingJob.findUnique({ where: { id: job.id } });
    expect(doneJob?.status).toBe('COMPLETED');
    spyOk.mockRestore();
  });

  it('supports editor catalog creation, review submission, publishing, and admin analytics', async () => {
    const editorToken = await loginAs('editor@streamsphere.local');
    const adminToken = await loginAs('admin@streamsphere.local');

    const created = await request(app)
      .post('/api/v1/catalog')
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        title: 'Starlight Archive',
        slug: `starlight-archive-${Date.now()}`,
        description: 'Educational space archive film',
        synopsis: 'Detailed mission retrospective',
        releaseYear: 2026,
        durationSeconds: 1800,
        requiredTier: 'FREE',
        visibility: 'PUBLIC',
      });
    expect(created.status).toBe(201);
    const contentId = created.body.data.id;

    const review = await request(app)
      .post(`/api/v1/catalog/${contentId}/submit-review`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(review.status).toBe(200);
    expect(review.body.data.publicationStatus).toBe('IN_REVIEW');

    const published = await request(app)
      .post(`/api/v1/catalog/${contentId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(published.status).toBe(200);
    expect(published.body.data.publicationStatus).toBe('PUBLISHED');

    const overview = await request(app)
      .get('/api/v1/analytics/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.publishedContents).toBeGreaterThanOrEqual(2);
  });
});
