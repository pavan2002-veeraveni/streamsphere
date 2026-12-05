'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { RoleName } from '@/types';
import { Badge, Button, Card, Input, LoadingState } from '@/components/common/ui';

const ALL_ROLES: RoleName[] = ['VIEWER', 'CONTENT_EDITOR', 'MEDIA_OPS', 'SUBSCRIPTION_SUPPORT', 'ADMIN'];

export default function AdminUsersPage() {
  const { notify } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', q],
    queryFn: async () =>
      (await apiClient.get(`/admin/users?q=${encodeURIComponent(q)}`)).data.data as Array<{
        id: string;
        email: string;
        fullName: string;
        status: string;
        userRoles: Array<{ role: { name: RoleName } }>;
        subscriptions: Array<{ status: string; plan: { name: string } }>;
      }>,
  });

  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: RoleName }) =>
      apiClient.put(`/admin/users/${userId}/roles`, { roles: [role] }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      notify('success', 'User role updated');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const statusMutation = useMutation({
    mutationFn: async ({ userId, status }: { userId: string; status: string }) =>
      apiClient.put(`/admin/users/${userId}/status`, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      notify('success', 'User status updated');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-white">User &amp; Role Management</h1>
        <div className="w-64">
          <Input placeholder="Search email or name..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {usersQuery.isLoading ? (
        <LoadingState />
      ) : (
        <Card className="divide-y divide-zinc-800">
          {usersQuery.data?.map((u) => {
            const currentRole = u.userRoles[0]?.role.name ?? 'VIEWER';
            return (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{u.fullName}</span>
                    <Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'}>{u.status}</Badge>
                  </div>
                  <p className="text-xs text-zinc-400">{u.email}</p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Role for ${u.email}`}
                    value={currentRole}
                    onChange={(e) => roleMutation.mutate({ userId: u.id, role: e.target.value as RoleName })}
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      statusMutation.mutate({
                        userId: u.id,
                        status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                      })
                    }
                  >
                    {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
