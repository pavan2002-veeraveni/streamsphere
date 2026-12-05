'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, Shield, Trash2 } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Badge, Button, Card, LoadingState } from '@/components/common/ui';

function ProfileInner() {
  const { user, notify, logout } = useAuth();
  const qc = useQueryClient();

  const devicesQuery = useQuery({
    queryKey: ['auth', 'devices'],
    queryFn: async () =>
      (await apiClient.get('/auth/devices')).data.data as Array<{
        id: string;
        deviceName: string;
        deviceType: string;
        deviceFingerprint: string;
        lastSeenAt: string;
        isRevoked: boolean;
      }>,
  });

  const revokeMutation = useMutation({
    mutationFn: async (deviceId: string) => apiClient.delete(`/auth/devices/${deviceId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['auth', 'devices'] });
      notify('info', 'Device revoked and active playback sessions terminated');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  if (!user) return <LoadingState />;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
      <h1 className="text-3xl font-bold text-white">Account &amp; Devices</h1>

      <Card className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-white">{user.fullName}</h2>
            <p className="text-sm text-zinc-400">{user.email}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {user.roles.map((r) => (
                <Badge key={r} tone="pro"><Shield className="h-3 w-3 mr-1" /> {r}</Badge>
              ))}
            </div>
          </div>
          <Button variant="danger" onClick={logout}>Sign Out</Button>
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <Laptop className="h-5 w-5 text-red-500" /> Registered Playback Devices
        </h2>
        {devicesQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card className="divide-y divide-zinc-800">
            {devicesQuery.data?.map((d) => (
              <div key={d.id} className="flex items-center justify-between p-4 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-white">{d.deviceName}</span>
                    <Badge tone={d.isRevoked ? 'danger' : 'success'}>
                      {d.isRevoked ? 'Revoked' : 'Active'}
                    </Badge>
                  </div>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {d.deviceType} · {d.deviceFingerprint} · Last seen {new Date(d.lastSeenAt).toLocaleString()}
                  </p>
                </div>
                {!d.isRevoked && (
                  <Button variant="danger" size="sm" onClick={() => revokeMutation.mutate(d.id)}>
                    <Trash2 className="h-3.5 w-3.5" /> Revoke
                  </Button>
                )}
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <RoleGuard>
      <ProfileInner />
    </RoleGuard>
  );
}
