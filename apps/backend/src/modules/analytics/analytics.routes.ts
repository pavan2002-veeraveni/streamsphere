import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { mediaServiceClient } from '../../integrations/mediaServiceClient';
import { authenticate, requireRoles } from '../../middleware/auth';
import { sendSuccess } from '../../utils/response';

const router = Router();

router.use(
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.CONTENT_EDITOR, RoleName.MEDIA_OPS, RoleName.SUBSCRIPTION_SUPPORT),
);

router.get('/overview', async (_req, res, next) => {
  try {
    const [
      totalUsers,
      totalContents,
      publishedContents,
      activeSubscriptions,
      totalPlaybackSessions,
      failedJobs,
      totalViewingEvents,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.content.count({ where: { deletedAt: null } }),
      prisma.content.count({ where: { deletedAt: null, publicationStatus: 'PUBLISHED' } }),
      prisma.subscription.count({ where: { status: { in: ['ACTIVE', 'TRIALING'] } } }),
      prisma.playbackSession.count(),
      prisma.processingJob.count({ where: { status: 'FAILED' } }),
      prisma.viewingEvent.count(),
    ]);

    sendSuccess(res, {
      totalUsers,
      totalContents,
      publishedContents,
      activeSubscriptions,
      totalPlaybackSessions,
      failedJobs,
      totalViewingEvents,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/viewing', async (_req, res, next) => {
  try {
    const [events, rawViewingEvents, recentErrors] = await Promise.all([
      prisma.viewingEvent.groupBy({
        by: ['eventType'],
        _count: { id: true },
      }),
      prisma.viewingEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
      prisma.playbackError.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const pythonAggregated = await mediaServiceClient.aggregateViewingAnalytics(
      rawViewingEvents.map((ev) => ({
        content_id: ev.contentId,
        user_id: ev.userId,
        event_type: ev.eventType,
        position_seconds: ev.positionSeconds,
      })),
    );

    sendSuccess(res, { eventCounts: events, recentErrors, pythonAggregated });
  } catch (err) {
    next(err);
  }
});

router.get('/content-performance', async (_req, res, next) => {
  try {
    const contents = await prisma.content.findMany({
      where: { deletedAt: null, publicationStatus: 'PUBLISHED' },
      select: {
        id: true,
        title: true,
        slug: true,
        popularityScore: true,
        requiredTier: true,
        _count: {
          select: {
            viewingEvents: true,
            playbackSessions: true,
            watchProgress: true,
          },
        },
      },
      orderBy: { popularityScore: 'desc' },
      take: 15,
    });
    sendSuccess(res, contents);
  } catch (err) {
    next(err);
  }
});

router.get('/subscriptions', async (_req, res, next) => {
  try {
    const [byStatus, txTotals, plans] = await Promise.all([
      prisma.subscription.groupBy({ by: ['status'], _count: { id: true } }),
      prisma.subscriptionTransaction.groupBy({
        by: ['status'],
        _count: { id: true },
        _sum: { amountCents: true },
      }),
      prisma.subscriptionPlan.findMany({
        include: { _count: { select: { subscriptions: true } } },
      }),
    ]);
    sendSuccess(res, { byStatus, transactionTotals: txTotals, plans });
  } catch (err) {
    next(err);
  }
});

router.get('/processing', async (_req, res, next) => {
  try {
    const [jobsByStatus, recentJobs, recentFailures] = await Promise.all([
      prisma.processingJob.groupBy({ by: ['status'], _count: { id: true } }),
      prisma.processingJob.findMany({
        include: { mediaAsset: { select: { id: true, originalFilename: true, mimeType: true } } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.jobFailure.findMany({ orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    sendSuccess(res, { jobsByStatus, recentJobs, recentFailures });
  } catch (err) {
    next(err);
  }
});

export default router;
