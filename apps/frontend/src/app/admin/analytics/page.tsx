'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient, extractApiError } from '@/services/api';
import { Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function AdminAnalyticsPage() {
  const viewingQuery = useQuery({
    queryKey: ['analytics', 'viewing'],
    queryFn: async () =>
      (await apiClient.get('/analytics/viewing')).data.data as {
        eventCounts: Array<{ eventType: string; _count: { id: number } }>;
        recentErrors: Array<{ id: string; errorCode: string; errorMessage: string; createdAt: string }>;
      },
  });

  const subQuery = useQuery({
    queryKey: ['analytics', 'subscriptions'],
    queryFn: async () =>
      (await apiClient.get('/analytics/subscriptions')).data.data as {
        byStatus: Array<{ status: string; _count: { id: number } }>;
      },
  });

  if (viewingQuery.isLoading || subQuery.isLoading) return <LoadingState />;
  if (viewingQuery.isError) return <ErrorState message={extractApiError(viewingQuery.error)} />;

  const chartData =
    viewingQuery.data?.eventCounts.map((e) => ({
      event: e.eventType,
      count: e._count.id,
    })) ?? [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Viewing &amp; Subscription Analytics</h1>

      <Card className="p-5 space-y-4">
        <h2 className="text-base font-semibold text-white">Viewing Event Distribution</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <XAxis dataKey="event" stroke="#71717a" fontSize={12} />
              <YAxis stroke="#71717a" fontSize={12} />
              <Tooltip contentStyle={{ backgroundColor: '#18181b', borderColor: '#3f3f46', color: '#fff' }} />
              <Bar dataKey="count" fill="#f59e0b" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="p-5 space-y-3">
        <h2 className="text-base font-semibold text-white">Recent Playback &amp; Entitlement Errors</h2>
        {!viewingQuery.data?.recentErrors.length ? (
          <p className="text-xs text-zinc-500">No playback errors logged.</p>
        ) : (
          <div className="divide-y divide-zinc-800 text-xs">
            {viewingQuery.data.recentErrors.map((err) => (
              <div key={err.id} className="py-2 flex justify-between gap-4">
                <span className="font-mono text-red-400">{err.errorCode}</span>
                <span className="text-zinc-300 flex-1">{err.errorMessage}</span>
                <span className="text-zinc-500">{new Date(err.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
