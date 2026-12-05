'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient, extractApiError } from '@/services/api';
import { Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function AdminDashboardPage() {
  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview'],
    queryFn: async () => (await apiClient.get('/analytics/overview')).data.data as Record<string, number>,
  });

  const perfQuery = useQuery({
    queryKey: ['analytics', 'content-performance'],
    queryFn: async () =>
      (await apiClient.get('/analytics/content-performance')).data.data as Array<{
        id: string;
        title: string;
        popularityScore: number;
      }>,
  });

  if (overviewQuery.isLoading) return <LoadingState />;
  if (overviewQuery.isError) return <ErrorState message={extractApiError(overviewQuery.error)} />;

  const kpis = overviewQuery.data!;
  const cards = [
    { label: 'Total Users', value: kpis.totalUsers },
    { label: 'Published Titles', value: kpis.publishedContents },
    { label: 'Active Subscriptions', value: kpis.activeSubscriptions },
    { label: 'Playback Sessions', value: kpis.totalPlaybackSessions },
    { label: 'Viewing Events', value: kpis.totalViewingEvents },
    { label: 'Failed Processing Jobs', value: kpis.failedJobs },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Platform Overview</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label} className="p-5">
            <p className="text-xs text-zinc-400">{c.label}</p>
            <p className="mt-2 text-3xl font-extrabold text-white">{c.value}</p>
          </Card>
        ))}
      </div>

      {perfQuery.data && perfQuery.data.length > 0 && (
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">Top Content Popularity</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={perfQuery.data.slice(0, 8)}>
                <XAxis dataKey="title" stroke="#71717a" fontSize={11} tickLine={false} />
                <YAxis stroke="#71717a" fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#18181b', borderColor: '#3f3f46', color: '#fff' }}
                />
                <Bar dataKey="popularityScore" fill="#dc2626" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
    </div>
  );
}
