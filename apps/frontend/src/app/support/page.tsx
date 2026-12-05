'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HeadphonesIcon } from 'lucide-react';
import { formatPrice } from '@/lib/utils';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Badge, Button, Card, ErrorState, Input, LoadingState } from '@/components/common/ui';

function SupportInner() {
  const { notify } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['support', 'users', q],
    queryFn: async () =>
      (await apiClient.get(`/support/users?q=${encodeURIComponent(q)}`)).data.data as Array<{
        id: string;
        email: string;
        fullName: string;
        status: string;
        subscriptions: Array<{ status: string; plan: { name: string } }>;
      }>,
  });

  const profileQuery = useQuery({
    queryKey: ['support', 'profile', selectedUserId],
    enabled: Boolean(selectedUserId),
    queryFn: async () =>
      (await apiClient.get(`/support/users/${selectedUserId}/support-profile`)).data.data as {
        email: string;
        fullName: string;
        subscriptions: Array<{ id: string; status: string; currentPeriodEnd: string; plan: { name: string } }>;
        transactions: Array<{ id: string; amountCents: number; status: string; providerTxId: string; failureReason?: string }>;
        entitlementEvents: Array<{ id: string; decision: string; reasonCode: string; createdAt: string }>;
      },
  });

  const refundMutation = useMutation({
    mutationFn: async (transactionId: string) =>
      apiClient.post('/subscriptions/refund', {
        transactionId,
        idempotencyKey: `refund:${transactionId}`,
        reason: 'Support portal refund',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['support', 'profile', selectedUserId] });
      qc.invalidateQueries({ queryKey: ['support', 'users'] });
      notify('success', 'Refund processed idempotently and active playback revoked');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center gap-2">
            <HeadphonesIcon className="h-6 w-6 text-red-500" /> Subscription Support Portal
          </h1>
          <p className="text-sm text-zinc-400 mt-1">Inspect subscriber history, entitlement decisions, and sandbox transactions.</p>
        </div>
        <div className="w-72">
          <Input placeholder="Search subscriber email..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="divide-y divide-zinc-800">
          {usersQuery.isLoading ? (
            <LoadingState />
          ) : usersQuery.isError ? (
            <ErrorState message={extractApiError(usersQuery.error)} />
          ) : (
            usersQuery.data?.map((u) => (
              <div key={u.id} className="flex items-center justify-between p-4 text-sm">
                <div>
                  <p className="font-semibold text-white">{u.fullName}</p>
                  <p className="text-xs text-zinc-400">{u.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  {u.subscriptions[0] && (
                    <Badge tone={u.subscriptions[0].status === 'ACTIVE' ? 'success' : 'danger'}>
                      {u.subscriptions[0].plan.name} · {u.subscriptions[0].status}
                    </Badge>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setSelectedUserId(u.id)}>
                    Inspect
                  </Button>
                </div>
              </div>
            ))
          )}
        </Card>

        <Card className="p-5 space-y-4">
          {!selectedUserId ? (
            <p className="text-sm text-zinc-500">Select a user on the left to inspect entitlements and transactions.</p>
          ) : profileQuery.isLoading ? (
            <LoadingState />
          ) : profileQuery.data ? (
            <div className="space-y-4 text-xs">
              <div>
                <h2 className="text-base font-bold text-white">{profileQuery.data.fullName}</h2>
                <p className="text-zinc-400">{profileQuery.data.email}</p>
              </div>
              <div>
                <h3 className="font-semibold text-zinc-200 mb-2">Recent Entitlement Checks</h3>
                <div className="space-y-1.5">
                  {profileQuery.data.entitlementEvents.slice(0, 6).map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between border-b border-zinc-800 pb-1">
                      <Badge tone={ev.decision === 'GRANTED' ? 'success' : 'danger'}>{ev.decision}</Badge>
                      <span className="font-mono text-zinc-300">{ev.reasonCode}</span>
                      <span className="text-zinc-500">{new Date(ev.createdAt).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-zinc-200 mb-2">Sandbox Transactions</h3>
                <div className="space-y-1.5">
                  {profileQuery.data.transactions.slice(0, 6).map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between border-b border-zinc-800 pb-1 gap-2">
                      <span className="font-mono text-zinc-300">{tx.providerTxId}</span>
                      <span>{formatPrice(tx.amountCents)}</span>
                      <div className="flex items-center gap-2">
                        <Badge tone={tx.status === 'SUCCEEDED' ? 'success' : 'danger'}>{tx.status}</Badge>
                        {tx.status === 'SUCCEEDED' && tx.amountCents > 0 && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={refundMutation.isPending}
                            onClick={() => refundMutation.mutate(tx.id)}
                          >
                            Refund
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}

export default function SupportPortalPage() {
  return (
    <RoleGuard allowedRoles={['SUBSCRIPTION_SUPPORT', 'ADMIN']}>
      <SupportInner />
    </RoleGuard>
  );
}
