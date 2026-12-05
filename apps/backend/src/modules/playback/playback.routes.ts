import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { storageAdapter } from '../../integrations/storage';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ForbiddenError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  authorizePlaybackRefresh,
  createPlaybackSession,
  recordHeartbeat,
  revokePlaybackSession,
  syncWatchProgress,
  verifyAndResolveStreamTarget,
} from './playback.service';

const router = Router();

const createSessionSchema = z.object({
  contentId: z.string().uuid(),
  deviceId: z.string().uuid().optional(),
});

const authorizeSchema = z.object({
  sessionId: z.string().uuid(),
});

const heartbeatSchema = z.object({
  sessionId: z.string().uuid(),
  positionSeconds: z.coerce.number().int().min(0).default(0),
});

const progressSchema = z.object({
  contentId: z.string().uuid(),
  positionSeconds: z.coerce.number().int().min(0),
  durationSeconds: z.coerce.number().int().positive(),
  playbackSessionId: z.string().uuid().optional(),
});

router.post('/sessions', authenticate, validateRequest({ body: createSessionSchema }), async (req, res, next) => {
  try {
    const result = await createPlaybackSession({
      userId: req.user!.userId,
      contentId: req.body.contentId,
      deviceId: req.body.deviceId ?? req.user!.deviceId,
      ipAddress: req.ip,
      requestId: req.requestId,
    });
    sendSuccess(res, result, 'Playback session authorized', 201);
  } catch (err) {
    next(err);
  }
});

router.post('/authorize', authenticate, validateRequest({ body: authorizeSchema }), async (req, res, next) => {
  try {
    const result = await authorizePlaybackRefresh(req.user!.userId, req.body.sessionId);
    sendSuccess(res, result, 'Playback token refreshed');
  } catch (err) {
    next(err);
  }
});

/**
 * Protected Media Delivery Boundary
 * Validates signed short-lived token, session revocation, and real-time subscription entitlement.
 */
router.get('/stream/:sessionId/media', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const resolved = await verifyAndResolveStreamTarget(String(req.params.sessionId), token);
    const stats = await storageAdapter.getStats(resolved.storageKey);
    const fileSize = stats.size;
    const range = req.headers.range;

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Accept-Ranges', 'bytes');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunkSize,
        'Content-Type': resolved.mimeType,
      });
      storageAdapter.createReadStream(resolved.storageKey, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': resolved.mimeType,
      });
      storageAdapter.createReadStream(resolved.storageKey).pipe(res);
    }
  } catch (err) {
    next(err);
  }
});

router.get('/stream/:sessionId/manifest.m3u8', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    await verifyAndResolveStreamTarget(String(req.params.sessionId), token);
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-store');
    res.send(
      [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-TARGETDURATION:10',
        `#EXTINF:10.0,`,
        `/api/v1/playback/stream/${req.params.sessionId}/media?token=${encodeURIComponent(token)}`,
        '#EXT-X-ENDLIST',
      ].join('\n'),
    );
  } catch (err) {
    next(err);
  }
});

router.post('/heartbeat', authenticate, validateRequest({ body: heartbeatSchema }), async (req, res, next) => {
  try {
    const result = await recordHeartbeat(req.user!.userId, req.body.sessionId, req.body.positionSeconds);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});

router.post('/progress', authenticate, validateRequest({ body: progressSchema }), async (req, res, next) => {
  try {
    const progress = await syncWatchProgress({
      userId: req.user!.userId,
      contentId: req.body.contentId,
      positionSeconds: req.body.positionSeconds,
      durationSeconds: req.body.durationSeconds,
      playbackSessionId: req.body.playbackSessionId,
    });
    sendSuccess(res, progress, 'Watch progress saved');
  } catch (err) {
    next(err);
  }
});

router.post('/sessions/:id/revoke', authenticate, async (req, res, next) => {
  try {
    const session = await prisma.playbackSession.findUnique({ where: { id: String(req.params.id) } });
    if (session && session.userId !== req.user!.userId && !req.user!.roles.includes(RoleName.ADMIN)) {
      throw new ForbiddenError('Cannot revoke another user playback session');
    }
    await revokePlaybackSession(String(req.params.id), req.user!.userId, 'USER_OR_ADMIN_REVOKED');
    sendSuccess(res, { revoked: true }, 'Playback session revoked');
  } catch (err) {
    next(err);
  }
});

router.get('/history', authenticate, async (req, res, next) => {
  try {
    const history = await prisma.watchHistory.findMany({
      where: { userId: req.user!.userId },
      include: {
        content: {
          include: {
            categories: { include: { category: true } },
            genres: { include: { genre: true } },
          },
        },
      },
      orderBy: { watchedAt: 'desc' },
      take: 40,
    });
    sendSuccess(res, history);
  } catch (err) {
    next(err);
  }
});

router.get('/continue-watching', authenticate, async (req, res, next) => {
  try {
    const items = await prisma.watchProgress.findMany({
      where: {
        userId: req.user!.userId,
        completed: false,
        positionSeconds: { gt: 0 },
      },
      include: {
        content: {
          include: {
            categories: { include: { category: true } },
            genres: { include: { genre: true } },
          },
        },
      },
      orderBy: { lastWatchedAt: 'desc' },
      take: 15,
    });
    sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

export default router;
