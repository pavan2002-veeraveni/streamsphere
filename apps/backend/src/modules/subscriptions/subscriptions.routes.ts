import crypto from 'node:crypto';
import { Router } from 'express';
import { BillingInterval, Prisma, RoleName, SubscriptionStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { emailAdapter } from '../../integrations/email';
import { paymentAdapter } from '../../integrations/payment';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import { recordAuditLog } from '../audit/audit.service';

const router = Router();

const subscribeSchema = z.object({
  planCode: z.string().min(2).max(60),
  idempotencyKey: z.string().min(4).max(128).optional(),
  autoConfirmSandbox: z.boolean().optional(),
});

const cancelSchema = z.object({
  immediate: z.boolean().default(false),
});

router.get('/plans', async (_req, res, next) => {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { priceCents: 'asc' },
    });
    sendSuccess(res, plans, 'Subscription plans retrieved');
  } catch (err) {
    next(err);
  }
});

router.get('/current', authenticate, async (req, res, next) => {
  try {
    const sub = await prisma.subscription.findFirst({
      where: { userId: req.user!.userId },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });

    if (sub && sub.currentPeriodEnd <= new Date() && sub.status !== SubscriptionStatus.EXPIRED) {
      const updated = await prisma.subscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.EXPIRED, expiredAt: new Date(), version: { increment: 1 } },
        include: { plan: true },
      });
      sendSuccess(res, updated, 'Current subscription retrieved');
      return;
    }

    sendSuccess(res, sub, 'Current subscription retrieved');
  } catch (err) {
    next(err);
  }
});

router.get('/history', authenticate, async (req, res, next) => {
  try {
    const [subscriptions, transactions] = await Promise.all([
      prisma.subscription.findMany({
        where: { userId: req.user!.userId },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.subscriptionTransaction.findMany({
        where: { userId: req.user!.userId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    sendSuccess(res, { subscriptions, transactions });
  } catch (err) {
    next(err);
  }
});

const handleSubscribe: import('express').RequestHandler = async (req, res, next) => {
  try {
    const plan = await prisma.subscriptionPlan.findUnique({ where: { code: req.body.planCode } });
    if (!plan || !plan.isActive) {
      throw new NotFoundError('Subscription plan not found');
    }

    const idempotencyKey = req.body.idempotencyKey || `sub-${req.user!.userId}-${plan.code}-${Date.now()}`;
    const existingTx = await prisma.subscriptionTransaction.findUnique({ where: { idempotencyKey } });
    if (existingTx) {
      const sub = await prisma.subscription.findUnique({
        where: { id: existingTx.subscriptionId },
        include: { plan: true },
      });
      sendSuccess(res, { subscription: sub, transaction: existingTx, idempotentReplay: true });
      return;
    }

    const now = new Date();
    const durationDays =
      plan.billingInterval === BillingInterval.ANNUAL ? 365 : plan.billingInterval === BillingInterval.MONTHLY ? 30 : 365;
    const periodEnd = new Date(now.getTime() + durationDays * 86400_000);
    const isFree = plan.priceCents === 0;

    const checkout = paymentAdapter.createCheckout(plan.id, plan.priceCents, plan.currency);

    const { subscription, transaction } = await prisma.$transaction(async (tx) => {
      // Expire or replace prior active subscriptions on plan change when immediately active
      if (isFree) {
        await tx.subscription.updateMany({
          where: { userId: req.user!.userId, status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING] } },
          data: { status: SubscriptionStatus.CANCELLED, cancelledAt: now },
        });
      }

      const createdSub = await tx.subscription.create({
        data: {
          userId: req.user!.userId,
          planId: plan.id,
          status: isFree ? SubscriptionStatus.ACTIVE : SubscriptionStatus.PAST_DUE,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          providerSubscriptionId: `sbx_sub_${crypto.randomUUID().slice(0, 12)}`,
        },
        include: { plan: true },
      });

      const createdTx = await tx.subscriptionTransaction.create({
        data: {
          subscriptionId: createdSub.id,
          userId: req.user!.userId,
          amountCents: plan.priceCents,
          currency: plan.currency,
          status: isFree ? 'SUCCEEDED' : 'PENDING',
          provider: checkout.provider,
          providerTxId: checkout.providerTxId,
          idempotencyKey,
        },
      });

      return { subscription: createdSub, transaction: createdTx };
    });

    // Notice: Paid plans are NEVER activated merely because frontend called /subscribe!
    // They remain PENDING / PAST_DUE until server-side verified webhook confirms payment.
    let finalSub = subscription;
    let finalTx = transaction;

    if (!isFree && req.body.autoConfirmSandbox) {
      // Explicit server-side sandbox webhook dispatch for educational testing
      const webhookPayload = {
        eventId: `evt_${crypto.randomUUID().slice(0, 12)}`,
        eventType: 'payment.succeeded',
        providerTxId: transaction.providerTxId,
        subscriptionId: subscription.id,
      };
      const raw = JSON.stringify(webhookPayload);
      const sig = paymentAdapter.signWebhookPayload(raw);
      if (paymentAdapter.verifyWebhookSignature(raw, sig)) {
        const activated = await applyVerifiedPaymentWebhook(webhookPayload);
        finalSub = activated.subscription ?? finalSub;
        finalTx = activated.transaction ?? finalTx;
      }
    }

    await recordAuditLog({
      actorId: req.user!.userId,
      action: 'SUBSCRIPTION_INITIATED',
      resourceType: 'Subscription',
      resourceId: finalSub.id,
      requestId: req.requestId,
      details: { planCode: plan.code, status: finalSub.status },
    });

    sendSuccess(
      res,
      {
        subscription: finalSub,
        transaction: finalTx,
        checkout,
      },
      isFree ? 'Free plan activated' : 'Subscription checkout created; awaiting verified payment webhook',
      201,
    );
  } catch (err) {
    next(err);
  }
};

router.post('/subscribe', authenticate, validateRequest({ body: subscribeSchema }), handleSubscribe);
router.post('/', authenticate, validateRequest({ body: subscribeSchema }), handleSubscribe);

router.post('/cancel', authenticate, validateRequest({ body: cancelSchema }), async (req, res, next) => {
  try {
    const active = await prisma.subscription.findFirst({
      where: {
        userId: req.user!.userId,
        status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!active) {
      throw new NotFoundError('No active subscription found');
    }

    const now = new Date();
    const updated = await prisma.subscription.update({
      where: { id: active.id },
      data: req.body.immediate
        ? {
            status: SubscriptionStatus.CANCELLED,
            cancelAtPeriodEnd: false,
            cancelledAt: now,
            expiredAt: now,
            currentPeriodEnd: now,
            version: { increment: 1 },
          }
        : {
            status: SubscriptionStatus.CANCELLED,
            cancelAtPeriodEnd: true,
            cancelledAt: now,
            version: { increment: 1 },
          },
      include: { plan: true },
    });

    if (req.body.immediate) {
      await prisma.playbackSession.updateMany({
        where: { userId: req.user!.userId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: now, revokeReason: 'SUBSCRIPTION_CANCELLED' },
      });
    }

    await emailAdapter.sendNotification({
      userId: req.user!.userId,
      type: 'SUBSCRIPTION_CANCELLED',
      title: 'StreamSphere Subscription Cancelled',
      body: `Your ${updated.plan.name} subscription has been cancelled.`,
    });

    await recordAuditLog({
      actorId: req.user!.userId,
      action: 'SUBSCRIPTION_CANCELLED',
      resourceType: 'Subscription',
      resourceId: updated.id,
      requestId: req.requestId,
      details: { immediate: req.body.immediate },
    });

    sendSuccess(res, updated, 'Subscription cancelled');
  } catch (err) {
    next(err);
  }
});

async function applyVerifiedPaymentWebhook(payload: {
  eventId: string;
  eventType: string;
  providerTxId?: string;
  subscriptionId?: string;
  failureReason?: string;
}) {
  const existingWebhook = await prisma.paymentWebhook.findUnique({ where: { eventId: payload.eventId } });
  if (existingWebhook) {
    return { duplicate: true, subscription: null, transaction: null };
  }

  return prisma.$transaction(async (tx) => {
    await tx.paymentWebhook.create({
      data: {
        provider: 'sandbox_pay',
        eventId: payload.eventId,
        eventType: payload.eventType,
        signatureValid: true,
        payload: payload as unknown as Prisma.InputJsonValue,
        processedAt: new Date(),
        status: 'PROCESSED',
      },
    });

    const transaction = payload.providerTxId
      ? await tx.subscriptionTransaction.findUnique({ where: { providerTxId: payload.providerTxId } })
      : null;

    const targetSubId = transaction?.subscriptionId ?? payload.subscriptionId;
    if (!targetSubId) {
      throw new NotFoundError('Subscription for webhook event not found');
    }

    let updatedSub = null;
    let updatedTx = transaction;

    if (payload.eventType === 'payment.succeeded') {
      if (transaction) {
        updatedTx = await tx.subscriptionTransaction.update({
          where: { id: transaction.id },
          data: { status: 'SUCCEEDED' },
        });
      }
      const sub = await tx.subscription.findUnique({ where: { id: targetSubId } });
      if (sub) {
        // Cancel older active subscriptions for the same user
        await tx.subscription.updateMany({
          where: {
            userId: sub.userId,
            id: { not: sub.id },
            status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING] },
          },
          data: { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() },
        });
        updatedSub = await tx.subscription.update({
          where: { id: sub.id },
          data: { status: SubscriptionStatus.ACTIVE, expiredAt: null, version: { increment: 1 } },
          include: { plan: true },
        });
      }
    } else if (payload.eventType === 'payment.failed') {
      if (transaction) {
        updatedTx = await tx.subscriptionTransaction.update({
          where: { id: transaction.id },
          data: { status: 'FAILED', failureReason: payload.failureReason || 'Card declined in sandbox' },
        });
      }
      updatedSub = await tx.subscription.update({
        where: { id: targetSubId },
        data: { status: SubscriptionStatus.PAST_DUE, version: { increment: 1 } },
        include: { plan: true },
      });
    } else if (payload.eventType === 'subscription.expired') {
      updatedSub = await tx.subscription.update({
        where: { id: targetSubId },
        data: { status: SubscriptionStatus.EXPIRED, expiredAt: new Date(), version: { increment: 1 } },
        include: { plan: true },
      });
      await tx.playbackSession.updateMany({
        where: { userId: updatedSub.userId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: 'SUBSCRIPTION_EXPIRED' },
      });
    } else if (payload.eventType === 'payment.refunded') {
      if (transaction && transaction.status !== 'REFUNDED') {
        updatedTx = await tx.subscriptionTransaction.update({
          where: { id: transaction.id },
          data: { status: 'REFUNDED', failureReason: payload.failureReason || 'Refunded via webhook' },
        });
      }
      updatedSub = await tx.subscription.update({
        where: { id: targetSubId },
        data: {
          status: SubscriptionStatus.CANCELLED,
          cancelledAt: new Date(),
          expiredAt: new Date(),
          currentPeriodEnd: new Date(),
          version: { increment: 1 },
        },
        include: { plan: true },
      });
      await tx.playbackSession.updateMany({
        where: { userId: updatedSub.userId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: 'SUBSCRIPTION_REFUNDED' },
      });
    }

    return { duplicate: false, subscription: updatedSub, transaction: updatedTx };
  });
}

const refundSchema = z.object({
  transactionId: z.string().uuid(),
  idempotencyKey: z.string().min(4).max(128).optional(),
  reason: z.string().max(300).optional(),
});

router.post(
  '/refund',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.SUBSCRIPTION_SUPPORT),
  validateRequest({ body: refundSchema }),
  async (req, res, next) => {
    try {
      const txRow = await prisma.subscriptionTransaction.findUnique({
        where: { id: req.body.transactionId },
        include: { subscription: { include: { plan: true } } },
      });
      if (!txRow) throw new NotFoundError('Transaction not found');

      const idempotencyKey = req.body.idempotencyKey || `refund:${txRow.id}`;
      const existingWebhook = await prisma.webhookEvent.findUnique({
        where: { externalEventId: idempotencyKey },
      });

      if (txRow.status === 'REFUNDED' || existingWebhook) {
        sendSuccess(
          res,
          { transaction: txRow, subscription: txRow.subscription, duplicatePrevented: true },
          'Refund already processed (idempotent)',
        );
        return;
      }

      if (txRow.status !== 'SUCCEEDED') {
        throw new ConflictError('Only succeeded transactions can be refunded', 'INVALID_REFUND_STATE');
      }

      const now = new Date();
      const result = await prisma.$transaction(async (tx) => {
        await tx.webhookEvent.create({
          data: {
            source: 'refund_api',
            externalEventId: idempotencyKey,
            eventType: 'subscription.refunded',
            payload: { transactionId: txRow.id, reason: req.body.reason ?? 'Support refund' },
            processed: true,
          },
        });
        const updatedTx = await tx.subscriptionTransaction.update({
          where: { id: txRow.id },
          data: { status: 'REFUNDED', failureReason: req.body.reason ?? 'Refunded by support' },
        });
        const updatedSub = await tx.subscription.update({
          where: { id: txRow.subscriptionId },
          data: {
            status: SubscriptionStatus.CANCELLED,
            cancelledAt: now,
            expiredAt: now,
            currentPeriodEnd: now,
            version: { increment: 1 },
          },
          include: { plan: true },
        });
        await tx.playbackSession.updateMany({
          where: { userId: txRow.userId, status: 'ACTIVE' },
          data: { status: 'REVOKED', revokedAt: now, revokeReason: 'SUBSCRIPTION_REFUNDED' },
        });
        return { transaction: updatedTx, subscription: updatedSub };
      });

      await recordAuditLog({
        actorId: req.user!.userId,
        action: 'SUBSCRIPTION_REFUNDED',
        resourceType: 'SubscriptionTransaction',
        resourceId: txRow.id,
        requestId: req.requestId,
        details: { idempotencyKey, amountCents: txRow.amountCents },
      });

      sendSuccess(res, { ...result, duplicatePrevented: false }, 'Subscription refunded and playback revoked');
    } catch (err) {
      next(err);
    }
  },
);

router.post('/webhooks/:provider', async (req, res, next) => {
  try {
    const sig = req.header('X-Webhook-Signature');
    const rawBody = JSON.stringify(req.body);
    if (!paymentAdapter.verifyWebhookSignature(rawBody, sig)) {
      await prisma.paymentWebhook
        .create({
          data: {
            provider: String(req.params.provider),
            eventId: String(req.body?.eventId || `invalid_${Date.now()}`),
            eventType: String(req.body?.eventType || 'unknown'),
            signatureValid: false,
            payload: req.body ?? {},
            status: 'REJECTED_INVALID_SIGNATURE',
          },
        })
        .catch(() => undefined);
      throw new UnauthorizedError('INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature');
    }

    const schema = z.object({
      eventId: z.string().min(3),
      eventType: z.enum(['payment.succeeded', 'payment.failed', 'subscription.expired', 'payment.refunded']),
      providerTxId: z.string().optional(),
      subscriptionId: z.string().uuid().optional(),
      failureReason: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await applyVerifiedPaymentWebhook(parsed);

    if (result.duplicate) {
      sendSuccess(res, { processed: false, duplicate: true }, 'Webhook event already processed');
      return;
    }

    sendSuccess(res, { processed: true, subscription: result.subscription }, 'Webhook processed');
  } catch (err) {
    next(err);
  }
});

export default router;
