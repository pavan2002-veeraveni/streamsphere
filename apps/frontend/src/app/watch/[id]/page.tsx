'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import type { ContentItem, PlaybackSessionResponse } from '@/types';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { VideoPlayer } from '@/components/player/VideoPlayer';
import { Button, Card, LoadingState } from '@/components/common/ui';

function WatchContentInner() {
  const params = useParams<{ id: string }>();

  const contentQuery = useQuery({
    queryKey: ['catalog', 'detail', params.id],
    queryFn: async () => (await apiClient.get(`/catalog/${params.id}`)).data.data as ContentItem,
  });

  const sessionQuery = useQuery({
    queryKey: ['playback', 'session', params.id],
    enabled: Boolean(contentQuery.data?.id),
    retry: false,
    queryFn: async () =>
      (await apiClient.post('/playback/sessions', { contentId: contentQuery.data!.id })).data.data as PlaybackSessionResponse,
  });

  if (contentQuery.isLoading || sessionQuery.isLoading) {
    return <LoadingState label="Authorizing protected playback session..." />;
  }

  if (sessionQuery.isError) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <Card className="p-8 text-center space-y-4 border-red-500/40 bg-red-950/20">
          <ShieldAlert className="mx-auto h-12 w-12 text-red-400" />
          <h1 className="text-xl font-bold text-white">Playback Entitlement Required</h1>
          <p className="text-sm text-red-200">{extractApiError(sessionQuery.error)}</p>
          <div className="flex justify-center gap-3 pt-2">
            <Link href="/subscription">
              <Button variant="primary">Manage Subscription</Button>
            </Link>
            <Link href={`/content/${params.id}`}>
              <Button variant="secondary">Back to Details</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (!contentQuery.data || !sessionQuery.data) {
    return <LoadingState />;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      <div className="flex items-center justify-between">
        <Link href={`/content/${contentQuery.data.id}`} className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back to {contentQuery.data.title}
        </Link>
        <span className="text-xs text-zinc-500">Session ID: {sessionQuery.data.sessionId.slice(0, 12)}...</span>
      </div>

      <VideoPlayer
        session={sessionQuery.data}
        title={contentQuery.data.title}
        durationSeconds={contentQuery.data.durationSeconds}
        onSessionRefreshNeeded={() => sessionQuery.refetch()}
      />

      <Card className="p-5 space-y-2">
        <h1 className="text-xl font-bold text-white">{contentQuery.data.title}</h1>
        <p className="text-sm text-zinc-400">{contentQuery.data.synopsis}</p>
      </Card>
    </div>
  );
}

export default function WatchPage() {
  return (
    <RoleGuard>
      <WatchContentInner />
    </RoleGuard>
  );
}
