'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient, extractApiError } from '@/services/api';
import { Badge, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function AdminMediaPage() {
  const assetsQuery = useQuery({
    queryKey: ['media', 'assets'],
    queryFn: async () =>
      (await apiClient.get('/media/assets')).data.data as Array<{
        id: string;
        originalFilename: string;
        mimeType: string;
        fileSizeBytes: number;
        status: string;
        durationSeconds?: number;
        width?: number;
        height?: number;
        content?: { title: string } | null;
        renditions?: Array<{ qualityLabel: string }>;
        thumbnails?: Array<{ id: string }>;
      }>,
  });

  if (assetsQuery.isLoading) return <LoadingState />;
  if (assetsQuery.isError) return <ErrorState message={extractApiError(assetsQuery.error)} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Media Assets &amp; Renditions</h1>
      <Card className="divide-y divide-zinc-800">
        {assetsQuery.data?.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-sm">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white">{a.originalFilename}</span>
                <Badge tone={a.status === 'COMPLETED' ? 'success' : a.status === 'FAILED' ? 'danger' : 'warning'}>
                  {a.status}
                </Badge>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                {a.mimeType} · {a.fileSizeBytes} bytes · {a.width ?? 0}x{a.height ?? 0} ·{' '}
                {a.content?.title ? `Attached: ${a.content.title}` : 'Unattached'}
              </p>
            </div>
            <div className="text-xs text-zinc-400">
              Renditions: {a.renditions?.length ?? 0} · Thumbnails: {a.thumbnails?.length ?? 0}
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
