'use client';

import React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, ShieldCheck } from 'lucide-react';
import { formatPrice } from '@/lib/utils';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { Subscription, SubscriptionPlan } from '@/types';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Badge, Button, Card, ErrorState, LoadingState } from '@/components/common/ui';

function SubscriptionInner() {
  const { notify, refreshProfile } = useAuth();
  const qc = useQueryClient();

  const currentQuery = useQuery({
    queryKey: ['subscription', 'current'],
    queryFn: async () => (await apiClient.get('/subscriptions/current')).data.data as Subscription | null,
  });

  const historyQuery = useQuery({
    queryKey: ['subscription', 'history'],
    queryFn: async () =>
      (await apiClient.get('/subscriptions/history')).data.data as {
        subscriptions: Subscription[];
        transactions: Array<{
          id: string;
          amountCents: number;
          currency: string;
          status: string;
          providerTxId: string;
          createdAt: string;
        }>;
      },
  });

  const plansQuery = useQuery({
    queryKey: ['subscription-plans'],
    queryFn: async () => (await apiClient.get('/subscriptions/plans')).data.data as SubscriptionPlan[],
  });

  const switchMutation = useMutation({
    mutationFn: async (planCode: string) =>
      apiClient.post('/subscriptions', { planCode, autoConfirmSandbox: true }),
    onSuccess: async () => {
      await refreshProfile();
      qc.invalidateQueries({ queryKey: ['subscription'] });
      notify('success', 'Subscription plan updated');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: async (immediate: boolean) => apiClient.post('/subscriptions/cancel', { immediate }),
    onSuccess: async () => {
      await refreshProfile();
      qc.invalidateQueries({ queryKey: ['subscription'] });
      notify('info', 'Subscription cancelled');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  if (currentQuery.isLoading) return <LoadingState />;
  if (currentQuery.isError) return <div className="mx-auto max-w-4xl p-6"><ErrorState message={extractApiError(currentQuery.error)} /></div>;

  const sub = currentQuery.data;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white">Subscription &amp; Entitlements</h1>
          <p className="text-sm text-zinc-400 mt-1">Sandbox billing status, streaming limits, and transaction ledger.</p>
        </div>
        <Link href="/pricing"><Button variant="secondary">Compare All Plans</Button></Link>
      </div>

      <Card className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-white">{sub?.plan.name || 'No Active Plan'}</h2>
              {sub && (
                <Badge tone={sub.status === 'ACTIVE' ? 'success' : sub.status === 'EXPIRED' ? 'danger' : 'warning'}>
                  {sub.status}
                </Badge>
              )}
            </div>
            {sub && (
              <p className="text-xs text-zinc-400">
                Max {sub.plan.maxConcurrentStreams} concurrent streams · Max {sub.plan.maxVideoQuality} · Period ends{' '}
                {new Date(sub.currentPeriodEnd).toLocaleDateString()}
              </p>
            )}
          </div>
          {sub && sub.status === 'ACTIVE' && sub.plan.code !== 'FREE' && (
            <Button variant="danger" size="sm" onClick={() => cancelMutation.mutate(true)}>
              Cancel Immediately
            </Button>
          )}
        </div>
      </Card>

      {plansQuery.data && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" /> Switch Plan (Sandbox Checkout)
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {plansQuery.data.map((p) => (
              <Card key={p.id} className="p-4 flex flex-col justify-between gap-3">
                <div>
                  <p className="font-semibold text-white">{p.name}</p>
                  <p className="text-lg font-bold text-red-400 mt-1">{formatPrice(p.priceCents, p.currency)}</p>
                  <p className="text-xs text-zinc-400 mt-1">{p.maxConcurrentStreams} streams · {p.maxVideoQuality}</p>
                </div>
                <Button
                  size="sm"
                  variant={sub?.plan.code === p.code && sub?.status === 'ACTIVE' ? 'secondary' : 'primary'}
                  disabled={switchMutation.isPending}
                  onClick={() => switchMutation.mutate(p.code)}
                >
                  {sub?.plan.code === p.code && sub?.status === 'ACTIVE' ? 'Current Plan' : 'Activate'}
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      {historyQuery.data && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-zinc-400" /> Sandbox Transaction History
          </h2>
          <Card className="divide-y divide-zinc-800">
            {historyQuery.data.transactions.length === 0 ? (
              <p className="p-4 text-xs text-zinc-500">No transactions recorded yet.</p>
            ) : (
              historyQuery.data.transactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between p-4 text-xs">
                  <div>
                    <p className="font-medium text-zinc-200">{tx.providerTxId}</p>
                    <p className="text-zinc-500">{new Date(tx.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-white">{formatPrice(tx.amountCents, tx.currency)}</span>
                    <Badge tone={tx.status === 'SUCCEEDED' ? 'success' : tx.status === 'FAILED' ? 'danger' : 'warning'}>
                      {tx.status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </Card>
        </section>
      )}
    </div>
  );
}

export default function SubscriptionPage() {
  return (
    <RoleGuard>
      <SubscriptionInner />
    </RoleGuard>
  );
}
