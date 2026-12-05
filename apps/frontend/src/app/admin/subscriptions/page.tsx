'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatPrice } from '@/lib/utils';
import { apiClient, extractApiError } from '@/services/api';
import { Badge, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function AdminSubscriptionsPage() {
  const query = useQuery({
    queryKey: ['analytics', 'subscriptions'],
    queryFn: async () =>
      (await apiClient.get('/analytics/subscriptions')).data.data as {
        byStatus: Array<{ status: string; _count: { id: number } }>;
        transactionTotals: Array<{ status: string; _count: { id: number }; _sum: { amountCents: number | null } }>;
        plans: Array<{ id: string; name: string; code: string; priceCents: number; _count: { subscriptions: number } }>;
      },
  });

  if (query.isLoading) return <LoadingState />;
  if (query.isError) return <ErrorState message={extractApiError(query.error)} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Subscriptions Oversight</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {query.data?.plans.map((p) => (
          <Card key={p.id} className="p-4 space-y-1">
            <p className="text-xs text-zinc-400">{p.code}</p>
            <p className="text-lg font-bold text-white">{p.name}</p>
            <p className="text-sm text-red-400">{formatPrice(p.priceCents)}</p>
            <p className="text-xs text-zinc-400 pt-1">Subscribers: {p._count.subscriptions}</p>
          </Card>
        ))}
      </div>

      <Card className="p-5 space-y-3">
        <h2 className="text-base font-semibold text-white">Subscription Status Breakdown</h2>
        <div className="flex flex-wrap gap-3">
          {query.data?.byStatus.map((s) => (
            <Badge key={s.status}>{s.status}: {s._count.id}</Badge>
          ))}
        </div>
      </Card>
    </div>
  );
}
