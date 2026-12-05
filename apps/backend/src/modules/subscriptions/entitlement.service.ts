import { EntitlementDecision, Prisma, SubscriptionStatus, SubscriptionTier } from '@prisma/client';
import { prisma } from '../../database/prisma';

const TIER_RANK: Record<SubscriptionTier, number> = {
  FREE: 0,
  BASIC: 1,
  PRO: 2,
};

export interface EntitlementCheckResult {
  allowed: boolean;
  reasonCode: string;
  message: string;
  requiredTier: SubscriptionTier;
  effectiveTier: SubscriptionTier;
  maxConcurrentStreams: number;
  maxVideoQuality: string;
  subscriptionId?: string;
}

export async function evaluateContentEntitlement(params: {
  userId: string;
  contentId: string;
  playbackSessionId?: string;
  recordEvent?: boolean;
}): Promise<EntitlementCheckResult> {
  const content = await prisma.content.findUnique({
    where: { id: params.contentId },
    include: {
      entitlementRules: { where: { isActive: true }, take: 1 },
    },
  });

  if (!content || content.deletedAt) {
    return {
      allowed: false,
      reasonCode: 'CONTENT_NOT_FOUND',
      message: 'Content is unavailable',
      requiredTier: SubscriptionTier.PRO,
      effectiveTier: SubscriptionTier.FREE,
      maxConcurrentStreams: 1,
      maxVideoQuality: '480p',
    };
  }

  const ruleTier = content.entitlementRules[0]?.requiredTier ?? content.requiredTier;
  const now = new Date();

  const latestSub = await prisma.subscription.findFirst({
    where: { userId: params.userId },
    include: { plan: true },
    orderBy: { createdAt: 'desc' },
  });

  // Auto-expire stale periods server-side
  let subStatus = latestSub?.status;
  if (
    latestSub &&
    (subStatus === SubscriptionStatus.ACTIVE ||
      subStatus === SubscriptionStatus.TRIALING ||
      subStatus === SubscriptionStatus.CANCELLED) &&
    latestSub.currentPeriodEnd <= now
  ) {
    await prisma.subscription.update({
      where: { id: latestSub.id },
      data: { status: SubscriptionStatus.EXPIRED, expiredAt: now, version: { increment: 1 } },
    });
    subStatus = SubscriptionStatus.EXPIRED;
  }

  let effectiveTier: SubscriptionTier = SubscriptionTier.FREE;
  let maxConcurrentStreams = 1;
  let maxVideoQuality = '480p';
  let hasActiveSub = false;

  if (
    latestSub &&
    (subStatus === SubscriptionStatus.ACTIVE ||
      subStatus === SubscriptionStatus.TRIALING ||
      (subStatus === SubscriptionStatus.CANCELLED && latestSub.cancelAtPeriodEnd && latestSub.currentPeriodEnd > now))
  ) {
    hasActiveSub = true;
    effectiveTier = latestSub.plan.tier;
    maxConcurrentStreams = latestSub.plan.maxConcurrentStreams;
    maxVideoQuality = latestSub.plan.maxVideoQuality;
  }

  let result: EntitlementCheckResult;

  if (ruleTier === SubscriptionTier.FREE && content.visibility === 'PUBLIC') {
    // Even free content rejects explicitly suspended/expired accounts only if rule requires paid,
    // while free public items are accessible to authenticated viewers on FREE tier.
    result = {
      allowed: true,
      reasonCode: 'FREE_CONTENT_GRANTED',
      message: 'Free public access granted',
      requiredTier: ruleTier,
      effectiveTier,
      maxConcurrentStreams,
      maxVideoQuality,
      subscriptionId: latestSub?.id,
    };
  } else if (!latestSub) {
    result = {
      allowed: false,
      reasonCode: 'NO_ACTIVE_SUBSCRIPTION',
      message: `Requires ${ruleTier} subscription`,
      requiredTier: ruleTier,
      effectiveTier: SubscriptionTier.FREE,
      maxConcurrentStreams: 1,
      maxVideoQuality: '480p',
    };
  } else if (!hasActiveSub || subStatus === SubscriptionStatus.EXPIRED || subStatus === SubscriptionStatus.PAST_DUE) {
    result = {
      allowed: false,
      reasonCode: 'SUBSCRIPTION_EXPIRED',
      message: 'Your subscription has expired or is past due',
      requiredTier: ruleTier,
      effectiveTier: SubscriptionTier.FREE,
      maxConcurrentStreams: 1,
      maxVideoQuality: '480p',
      subscriptionId: latestSub.id,
    };
  } else if (TIER_RANK[effectiveTier] < TIER_RANK[ruleTier]) {
    result = {
      allowed: false,
      reasonCode: 'INSUFFICIENT_TIER',
      message: `Content requires ${ruleTier} plan (current: ${effectiveTier})`,
      requiredTier: ruleTier,
      effectiveTier,
      maxConcurrentStreams,
      maxVideoQuality,
      subscriptionId: latestSub.id,
    };
  } else {
    result = {
      allowed: true,
      reasonCode: 'ENTITLEMENT_GRANTED',
      message: 'Playback entitlement granted',
      requiredTier: ruleTier,
      effectiveTier,
      maxConcurrentStreams,
      maxVideoQuality,
      subscriptionId: latestSub.id,
    };
  }

  if (params.recordEvent !== false) {
    await prisma.entitlementEvent.create({
      data: {
        userId: params.userId,
        contentId: params.contentId,
        playbackSessionId: params.playbackSessionId ?? null,
        decision: result.allowed ? EntitlementDecision.GRANTED : EntitlementDecision.DENIED,
        reasonCode: result.reasonCode,
        metadata: {
          requiredTier: result.requiredTier,
          effectiveTier: result.effectiveTier,
          subscriptionId: result.subscriptionId ?? null,
        } as Prisma.InputJsonValue,
      },
    });
  }

  return result;
}
