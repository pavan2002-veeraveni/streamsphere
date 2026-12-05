'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { History, Play } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import type { ContentItem } from '@/types';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Button, Card, EmptyState, ErrorState, LoadingState } from '@/components/common/ui';

function WatchHistoryInner() {
  const historyQuery = useQuery({
    queryKey: ['playback', 'history'],
    queryFn: async () =>
      (await apiClient.get('/playback/history')).data.data as Array<{
        id: string;
        watchedSeconds: number;
        watchedAt: string;
        content: ContentItem;
      }>,
  });

  const continueQuery = useQuery({
    queryKey: ['playback', 'continue-watching'],
    queryFn: async () =>
      (await apiClient.get('/playback/continue-watching')).data.data as Array<{
        id: string;
        positionSeconds: number;
        completionRatio: number;
        content: ContentItem;
      }>,
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-10">
      <h1 className="text-3xl font-bold text-white flex items-center gap-2">
        <History className="h-6 w-6 text-red-500" /> Watch History &amp; Progress
      </h1>

      {continueQuery.data && continueQuery.data.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Continue Watching</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {continueQuery.data.map((item) => (
              <Card key={item.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-semibold text-white text-sm">{item.content.title}</p>
                  <p className="text-xs text-zinc-400 mt-1">
                    {Math.round(item.completionRatio * 100)}% completed ({item.positionSeconds}s)
                  </p>
                </div>
                <Link href={`/watch/${item.content.id}`}>
                  <Button size="sm"><Play className="h-3.5 w-3.5" /> Resume</Button>
                </Link>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Recent Playback Log</h2>
        {historyQuery.isLoading ? (
          <LoadingState />
        ) : historyQuery.isError ? (
          <ErrorState message={extractApiError(historyQuery.error)} />
        ) : !historyQuery.data?.length ? (
          <EmptyState title="No watch history yet" description="Start watching any title in the catalog to record progress." />
        ) : (
          <Card className="divide-y divide-zinc-800">
            {historyQuery.data.map((row) => (
              <div key={row.id} className="flex items-center justify-between p-4 text-sm">
                <div>
                  <Link href={`/content/${row.content.id}`} className="font-medium text-white hover:text-red-400">
                    {row.content.title}
                  </Link>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Watched at {new Date(row.watchedAt).toLocaleString()} · Position: {row.watchedSeconds}s
                  </p>
                </div>
                <Link href={`/watch/${row.content.id}`}>
                  <Button variant="secondary" size="sm">Watch</Button>
                </Link>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}

export default function WatchHistoryPage() {
  return (
    <RoleGuard>
      <WatchHistoryInner />
    </RoleGuard>
  );
}
