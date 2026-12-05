'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient, extractApiError } from '@/services/api';
import { Badge, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function AdminSettingsAuditPage() {
  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: async () =>
      (await apiClient.get('/admin/settings')).data.data as Array<{
        key: string;
        value: Record<string, unknown>;
        description?: string;
      }>,
  });

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit-logs'],
    queryFn: async () =>
      (await apiClient.get('/admin/audit-logs')).data.data as Array<{
        id: string;
        action: string;
        resourceType: string;
        resourceId?: string;
        createdAt: string;
        actor?: { email: string } | null;
      }>,
  });

  if (settingsQuery.isLoading || auditQuery.isLoading) return <LoadingState />;
  if (auditQuery.isError) return <ErrorState message={extractApiError(auditQuery.error)} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Platform Settings &amp; Audit Trail</h1>

      <Card className="p-5 space-y-3">
        <h2 className="text-base font-semibold text-white">System Settings</h2>
        {settingsQuery.data?.map((s) => (
          <div key={s.key} className="flex items-center justify-between border-b border-zinc-800 py-2 text-xs">
            <div>
              <p className="font-mono text-zinc-200">{s.key}</p>
              <p className="text-zinc-500">{s.description}</p>
            </div>
            <Badge>{JSON.stringify(s.value)}</Badge>
          </div>
        ))}
      </Card>

      <Card className="p-5 space-y-3">
        <h2 className="text-base font-semibold text-white">Recent Audit Logs</h2>
        <div className="divide-y divide-zinc-800 text-xs">
          {auditQuery.data?.map((log) => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div className="flex items-center gap-2">
                <Badge>{log.action}</Badge>
                <span className="text-zinc-300">{log.resourceType}</span>
                {log.actor && <span className="text-zinc-500">by {log.actor.email}</span>}
              </div>
              <span className="text-zinc-500">{new Date(log.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
