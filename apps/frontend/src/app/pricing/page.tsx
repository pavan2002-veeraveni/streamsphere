'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ShieldCheck } from 'lucide-react';
import { formatPrice } from '@/lib/utils';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { SubscriptionPlan } from '@/types';
import { Badge, Button, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function PricingPage() {
  const { user, notify, refreshProfile } = useAuth();
  const router = useRouter();

  const plansQuery = useQuery({
    queryKey: ['subscription-plans'],
    queryFn: async () => (await apiClient.get('/subscriptions/plans')).data.data as SubscriptionPlan[],
  });

  const subscribeMutation = useMutation({
    mutationFn: async (planCode: string) => {
      return (await apiClient.post('/subscriptions', { planCode, autoConfirmSandbox: true })).data;
    },
    onSuccess: async () => {
      await refreshProfile();
      notify('success', 'Subscription updated via sandbox payment webhook!');
      router.push('/subscription');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  if (plansQuery.isLoading) return <LoadingState />;
  if (plansQuery.isError) return <div className="mx-auto max-w-4xl p-6"><ErrorState message={extractApiError(plansQuery.error)} /></div>;

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 space-y-10">
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <Badge tone="pro">Sandbox Billing Mode</Badge>
        <h1 className="text-3xl font-extrabold text-white sm:text-4xl">Choose Your StreamSphere Plan</h1>
        <p className="text-sm text-zinc-400">
          Every subscription enforces server-side playback entitlements and concurrent device limits. No real payments are charged.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {plansQuery.data?.map((plan) => (
          <Card key={plan.id} className="flex flex-col justify-between p-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">{plan.name}</h2>
                <Badge tone={plan.tier === 'PRO' ? 'pro' : plan.tier === 'BASIC' ? 'basic' : 'free'}>
                  {plan.tier}
                </Badge>
              </div>
              <div className="text-3xl font-extrabold text-white">
                {formatPrice(plan.priceCents, plan.currency)}
                {plan.billingInterval !== 'FREE' && (
                  <span className="text-xs font-normal text-zinc-400"> / {plan.billingInterval.toLowerCase()}</span>
                )}
              </div>
              <p className="text-xs text-zinc-400">{plan.description}</p>
              <ul className="space-y-2 text-xs text-zinc-300 pt-2">
                <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-400" /> Up to {plan.maxConcurrentStreams} simultaneous stream(s)</li>
                <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-400" /> Max quality: {plan.maxVideoQuality}</li>
                <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-400" /> Signed playback gateway access</li>
              </ul>
            </div>

            <Button
              className="mt-6 w-full"
              variant={plan.tier === 'PRO' ? 'primary' : 'secondary'}
              disabled={subscribeMutation.isPending}
              onClick={() => {
                if (!user) {
                  router.push('/login');
                  return;
                }
                subscribeMutation.mutate(plan.code);
              }}
            >
              {user ? `Select ${plan.name}` : 'Sign In to Subscribe'}
            </Button>
          </Card>
        ))}
      </div>
    </div>
  );
}
