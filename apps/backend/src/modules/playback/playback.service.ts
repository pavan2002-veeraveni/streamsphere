import crypto from 'node:crypto';
import { MediaProcessingStatus, PlaybackSessionStatus, ViewingEventType } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';
import { cdnSigner } from '../../integrations/cdn';
import { cacheGet, cacheSet } from '../../integrations/redis';
import { storageAdapter } from '../../integrations/storage';
import { AppError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { evaluateContentEntitlement } from '../subscriptions/entitlement.service';

export async function createPlaybackSession(params: {
  userId: string;
  contentId: string;
  deviceId?: string;
  ipAddress?: string;
  requestId?: string;
}) {
  const content = await prisma.content.findUnique({
    where: { id: params.contentId },
    include: {
      mediaAssets: {
        where: { deletedAt: null, status: MediaProcessingStatus.COMPLETED },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { renditions: true },
      },
    },
  });

  if (!content || content.deletedAt || content.publicationStatus !== 'PUBLISHED') {
    throw new NotFoundError('Published content not found');
  }

  const asset = content.mediaAssets[0];
  if (!asset) {
    throw new AppError(404, 'MEDIA_ASSET_UNAVAILABLE', 'No processed media asset is ready for this content');
  }

  // Evaluate subscription entitlement server-side
  const entitlement = await evaluateContentEntitlement({
    userId: params.userId,
    contentId: content.id,
    recordEvent: true,
  });

  if (!entitlement.allowed) {
    throw new ForbiddenError(entitlement.reasonCode, entitlement.message);
  }

  // Resolve device
  let device = params.deviceId
    ? await prisma.userDevice.findFirst({ where: { id: params.deviceId, userId: params.userId, isRevoked: false } })
    : null;

  if (!device) {
    device = await prisma.userDevice.findFirst({
      where: { userId: params.userId, isRevoked: false },
      orderBy: { lastSeenAt: 'desc' },
    });
  }
  if (!device) {
    device = await prisma.userDevice.create({
      data: {
        userId: params.userId,
        deviceFingerprint: `auto-${crypto.randomUUID().slice(0, 12)}`,
        deviceName: 'Default Web Player',
        deviceType: 'WEB',
      },
    });
  }

  const now = new Date();
  const sessionExpiresAt = new Date(now.getTime() + env.PLAYBACK_SESSION_TTL_SECONDS * 1000);
  const jti = crypto.randomUUID();

  const { session, tokenResult } = await prisma.$transaction(async (tx) => {
    // Expire stale playback sessions and enforce concurrent device slot reservation atomically
    await tx.playbackSession.updateMany({
      where: { userId: params.userId, status: PlaybackSessionStatus.ACTIVE, expiresAt: { lte: now } },
      data: { status: PlaybackSessionStatus.EXPIRED },
    });

    const activeSessions = await tx.playbackSession.findMany({
      where: {
        userId: params.userId,
        status: PlaybackSessionStatus.ACTIVE,
        expiresAt: { gt: now },
      },
    });

    const activeOtherDevices = new Set(
      activeSessions.filter((s) => s.deviceId !== device!.id).map((s) => s.deviceId),
    );

    if (activeOtherDevices.size >= entitlement.maxConcurrentStreams) {
      await tx.playbackError.create({
        data: {
          userId: params.userId,
          contentId: content.id,
          errorCode: 'CONCURRENT_DEVICE_LIMIT_EXCEEDED',
          errorMessage: `Concurrent stream limit of ${entitlement.maxConcurrentStreams} exceeded`,
        },
      });
      throw new ForbiddenError(
        'CONCURRENT_DEVICE_LIMIT_EXCEEDED',
        `Concurrent device limit (${entitlement.maxConcurrentStreams}) exceeded. Stop playback on another device.`,
      );
    }

    const createdSession = await tx.playbackSession.create({
      data: {
        userId: params.userId,
        contentId: content.id,
        mediaAssetId: asset.id,
        deviceId: device!.id,
        status: PlaybackSessionStatus.ACTIVE,
        ipAddress: params.ipAddress,
        expiresAt: sessionExpiresAt,
      },
    });

    const signed = cdnSigner.signPlaybackToken({
      jti,
      sessionId: createdSession.id,
      userId: params.userId,
      contentId: content.id,
      mediaAssetId: asset.id,
      deviceId: device!.id,
    });

    await tx.playbackToken.create({
      data: {
        playbackSessionId: createdSession.id,
        jti,
        tokenHash: signed.tokenHash,
        expiresAt: signed.expiresAt,
      },
    });

    await tx.viewingEvent.create({
      data: {
        userId: params.userId,
        contentId: content.id,
        eventType: ViewingEventType.PLAY_START,
        positionSeconds: 0,
      },
    });

    return { session: createdSession, tokenResult: signed };
  });

  await recordAuditLog({
    actorId: params.userId,
    action: 'PLAYBACK_SESSION_CREATED',
    resourceType: 'PlaybackSession',
    resourceId: session.id,
    ipAddress: params.ipAddress,
    requestId: params.requestId,
    details: { contentId: content.id, deviceId: device.id },
  });

  const existingProgress = await prisma.watchProgress.findUnique({
    where: { userId_contentId: { userId: params.userId, contentId: content.id } },
  });

  return {
    sessionId: session.id,
    contentId: content.id,
    deviceId: device.id,
    playbackToken: tokenResult.token,
    tokenExpiresAt: tokenResult.expiresAt,
    sessionExpiresAt: session.expiresAt,
    streamUrl: cdnSigner.buildGatewayStreamUrl(session.id, tokenResult.token),
    manifestUrl: cdnSigner.buildGatewayManifestUrl(session.id, tokenResult.token),
    maxVideoQuality: entitlement.maxVideoQuality,
    renditions: asset.renditions,
    resumePositionSeconds: existingProgress?.positionSeconds ?? 0,
  };
}

export async function authorizePlaybackRefresh(userId: string, sessionId: string) {
  const session = await prisma.playbackSession.findUnique({ where: { id: sessionId } });
  if (!session || session.userId !== userId) {
    throw new NotFoundError('Playback session not found');
  }
  if (session.status !== PlaybackSessionStatus.ACTIVE || session.revokedAt || session.expiresAt <= new Date()) {
    throw new ForbiddenError('PLAYBACK_SESSION_INACTIVE', 'Playback session is expired or revoked');
  }

  // Must re-verify entitlement before minting a fresh short-lived token
  const entitlement = await evaluateContentEntitlement({
    userId,
    contentId: session.contentId,
    playbackSessionId: session.id,
    recordEvent: true,
  });
  if (!entitlement.allowed) {
    await revokePlaybackSession(session.id, userId, entitlement.reasonCode);
    throw new ForbiddenError(entitlement.reasonCode, entitlement.message);
  }

  const jti = crypto.randomUUID();
  const signed = cdnSigner.signPlaybackToken({
    jti,
    sessionId: session.id,
    userId,
    contentId: session.contentId,
    mediaAssetId: session.mediaAssetId,
    deviceId: session.deviceId,
  });

  await prisma.playbackToken.create({
    data: {
      playbackSessionId: session.id,
      jti,
      tokenHash: signed.tokenHash,
      expiresAt: signed.expiresAt,
    },
  });

  return {
    sessionId: session.id,
    playbackToken: signed.token,
    tokenExpiresAt: signed.expiresAt,
    streamUrl: cdnSigner.buildGatewayStreamUrl(session.id, signed.token),
  };
}

export async function verifyAndResolveStreamTarget(sessionId: string, rawToken: string) {
  let decoded;
  try {
    decoded = cdnSigner.verifyPlaybackToken(rawToken);
  } catch (err) {
    const isExpired = (err as Error).name === 'TokenExpiredError';
    throw new UnauthorizedError(
      isExpired ? 'PLAYBACK_TOKEN_EXPIRED' : 'INVALID_PLAYBACK_TOKEN',
      isExpired ? 'Playback token has expired' : 'Invalid playback token signature',
    );
  }

  if (decoded.sessionId !== sessionId) {
    throw new ForbiddenError('PLAYBACK_TOKEN_SESSION_MISMATCH', 'Playback token does not match session');
  }

  const revokedInCache =
    (await cacheGet(`playback:revoked:jti:${decoded.jti}`)) ||
    (await cacheGet(`playback:revoked:session:${sessionId}`));
  if (revokedInCache) {
    throw new ForbiddenError('PLAYBACK_TOKEN_REVOKED', 'Playback token or session has been revoked');
  }

  const [session, tokenRecord] = await Promise.all([
    prisma.playbackSession.findUnique({
      where: { id: sessionId },
      include: { mediaAsset: true, device: true },
    }),
    prisma.playbackToken.findUnique({ where: { jti: decoded.jti } }),
  ]);

  const now = new Date();
  if (!session || session.status !== PlaybackSessionStatus.ACTIVE || session.revokedAt || session.expiresAt <= now) {
    throw new ForbiddenError('PLAYBACK_SESSION_REVOKED', 'Playback session is no longer active');
  }
  if (session.device.isRevoked) {
    throw new ForbiddenError('DEVICE_REVOKED', 'Device has been revoked');
  }
  if (
    !tokenRecord ||
    tokenRecord.playbackSessionId !== sessionId ||
    tokenRecord.revokedAt ||
    tokenRecord.expiresAt <= now
  ) {
    throw new ForbiddenError('PLAYBACK_TOKEN_REVOKED', 'Playback token is revoked or expired');
  }

  // CRITICAL SECURITY CHECK: Re-validate current subscription entitlement at the media delivery boundary!
  // Prevents expired subscribers from reusing previously minted links/tokens.
  const entitlement = await evaluateContentEntitlement({
    userId: session.userId,
    contentId: session.contentId,
    playbackSessionId: session.id,
    recordEvent: false,
  });

  if (!entitlement.allowed) {
    await revokePlaybackSession(session.id, session.userId, entitlement.reasonCode);
    await prisma.playbackError.create({
      data: {
        playbackSessionId: session.id,
        userId: session.userId,
        contentId: session.contentId,
        errorCode: entitlement.reasonCode,
        errorMessage: entitlement.message,
      },
    });
    throw new ForbiddenError(entitlement.reasonCode, entitlement.message);
  }

  await prisma.playbackToken.update({
    where: { id: tokenRecord.id },
    data: { lastUsedAt: now },
  });

  const exists = await storageAdapter.exists(session.mediaAsset.storageKey);
  if (!exists) {
    throw new AppError(404, 'MEDIA_OBJECT_NOT_FOUND', 'Media object missing from storage');
  }

  return {
    session,
    storageKey: session.mediaAsset.storageKey,
    mimeType: session.mediaAsset.mimeType,
  };
}

export async function revokePlaybackSession(sessionId: string, actorUserId: string, reason = 'MANUAL_REVOCATION') {
  const session = await prisma.playbackSession.findUnique({ where: { id: sessionId } });
  if (!session) throw new NotFoundError('Playback session not found');

  const now = new Date();
  const tokens = await prisma.playbackToken.findMany({ where: { playbackSessionId: sessionId } });

  await prisma.$transaction([
    prisma.playbackSession.update({
      where: { id: sessionId },
      data: { status: PlaybackSessionStatus.REVOKED, revokedAt: now, revokeReason: reason },
    }),
    prisma.playbackToken.updateMany({
      where: { playbackSessionId: sessionId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  await cacheSet(`playback:revoked:session:${sessionId}`, '1', 3600);
  for (const t of tokens) {
    await cacheSet(`playback:revoked:jti:${t.jti}`, '1', 600);
  }

  await recordAuditLog({
    actorId: actorUserId,
    action: 'PLAYBACK_SESSION_REVOKED',
    resourceType: 'PlaybackSession',
    resourceId: sessionId,
    details: { reason },
  });
}

export async function recordHeartbeat(userId: string, sessionId: string, positionSeconds: number) {
  const session = await prisma.playbackSession.findUnique({ where: { id: sessionId } });
  if (!session || session.userId !== userId) {
    throw new NotFoundError('Playback session not found');
  }
  if (session.status !== PlaybackSessionStatus.ACTIVE || session.revokedAt || session.expiresAt <= new Date()) {
    throw new ForbiddenError('PLAYBACK_SESSION_INACTIVE', 'Playback session is inactive');
  }

  const entitlement = await evaluateContentEntitlement({
    userId,
    contentId: session.contentId,
    playbackSessionId: session.id,
    recordEvent: false,
  });
  if (!entitlement.allowed) {
    await revokePlaybackSession(session.id, userId, entitlement.reasonCode);
    throw new ForbiddenError(entitlement.reasonCode, entitlement.message);
  }

  await prisma.$transaction([
    prisma.playbackSession.update({
      where: { id: sessionId },
      data: { lastHeartbeatAt: new Date() },
    }),
    prisma.viewingEvent.create({
      data: {
        userId,
        contentId: session.contentId,
        eventType: ViewingEventType.HEARTBEAT,
        positionSeconds,
      },
    }),
  ]);

  return { active: true, sessionId, entitlementValid: true };
}

export async function syncWatchProgress(params: {
  userId: string;
  contentId: string;
  positionSeconds: number;
  durationSeconds: number;
  playbackSessionId?: string;
}) {
  const safeDuration = Math.max(1, params.durationSeconds);
  const safePos = Math.min(safeDuration, Math.max(0, params.positionSeconds));
  const completionRatio = Number((safePos / safeDuration).toFixed(4));
  const completed = completionRatio >= 0.9;

  const progress = await prisma.$transaction(async (tx) => {
    const upserted = await tx.watchProgress.upsert({
      where: { userId_contentId: { userId: params.userId, contentId: params.contentId } },
      update: {
        positionSeconds: safePos,
        durationSeconds: safeDuration,
        completionRatio,
        completed,
        lastWatchedAt: new Date(),
      },
      create: {
        userId: params.userId,
        contentId: params.contentId,
        positionSeconds: safePos,
        durationSeconds: safeDuration,
        completionRatio,
        completed,
      },
    });

    await tx.watchHistory.create({
      data: {
        userId: params.userId,
        contentId: params.contentId,
        playbackSessionId: params.playbackSessionId ?? null,
        watchedSeconds: safePos,
      },
    });

    if (completed) {
      await tx.viewingEvent.create({
        data: {
          userId: params.userId,
          contentId: params.contentId,
          eventType: ViewingEventType.COMPLETE,
          positionSeconds: safePos,
        },
      });
    }

    return upserted;
  });

  return progress;
}
