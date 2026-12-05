'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import { Badge, Button, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function AdminProcessingPage() {
  const { notify } = useAuth();
  const qc = useQueryClient();

  const procQuery = useQuery({
    queryKey: ['analytics', 'processing'],
    queryFn: async () =>
      (await apiClient.get('/analytics/processing')).data.data as {
        jobsByStatus: Array<{ status: string; _count: { id: number } }>;
        recentJobs: Array<{
          id: string;
          status: string;
          attempts: number;
          errorMessage?: string | null;
          mediaAsset?: { originalFilename: string };
        }>;
        recentFailures: Array<{ id: string; errorName: string; errorMessage: string; createdAt: string }>;
      },
  });

  const retryMutation = useMutation({
    mutationFn: async (jobId: string) =>
      apiClient.post(`/media/processing/${jobId}/retry`, { processSynchronously: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['analytics', 'processing'] });
      notify('success', 'Processing job re-queued');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  if (procQuery.isLoading) return <LoadingState />;
  if (procQuery.isError) return <ErrorState message={extractApiError(procQuery.error)} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Media Processing Jobs</h1>

      <div className="flex flex-wrap gap-3">
        {procQuery.data?.jobsByStatus.map((s) => (
          <Card key={s.status} className="px-4 py-3 text-xs">
            <span className="text-zinc-400">{s.status}: </span>
            <span className="font-bold text-white">{s._count.id}</span>
          </Card>
        ))}
      </div>

      <Card className="divide-y divide-zinc-800">
        {procQuery.data?.recentJobs.map((job) => (
          <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-white">{job.mediaAsset?.originalFilename ?? job.id}</span>
                <Badge tone={job.status === 'COMPLETED' ? 'success' : job.status === 'FAILED' ? 'danger' : 'warning'}>
                  {job.status}
                </Badge>
              </div>
              {job.errorMessage && <p className="text-xs text-red-400 mt-1">{job.errorMessage}</p>}
            </div>
            {job.status === 'FAILED' && (
              <Button size="sm" variant="secondary" onClick={() => retryMutation.mutate(job.id)}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry Job
              </Button>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}
