'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Lock, Globe } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { Playlist } from '@/types';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState } from '@/components/common/ui';

function PlaylistsInner() {
  const { notify } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'PRIVATE' | 'PUBLIC'>('PRIVATE');

  const query = useQuery({
    queryKey: ['playlists', 'mine'],
    queryFn: async () => (await apiClient.get('/playlists')).data.data as Playlist[],
  });

  const createMutation = useMutation({
    mutationFn: async () => apiClient.post('/playlists', { name, description, visibility }),
    onSuccess: () => {
      setName('');
      setDescription('');
      qc.invalidateQueries({ queryKey: ['playlists'] });
      notify('success', 'Playlist created');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/playlists/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['playlists'] });
      notify('info', 'Playlist deleted');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const removeItemMutation = useMutation({
    mutationFn: async ({ playlistId, itemId }: { playlistId: string; itemId: string }) =>
      apiClient.delete(`/playlists/${playlistId}/items/${itemId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['playlists'] });
      notify('info', 'Removed item from playlist');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-white">My Playlists</h1>
        <p className="text-sm text-zinc-400 mt-1">Organize private or public watchlists across StreamSphere.</p>
      </div>

      <Card className="p-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2) createMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-4"
        >
          <Input placeholder="Playlist name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input placeholder="Optional description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <select
            aria-label="Playlist visibility"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as 'PRIVATE' | 'PUBLIC')}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
          >
            <option value="PRIVATE">Private</option>
            <option value="PUBLIC">Public</option>
          </select>
          <Button type="submit" disabled={createMutation.isPending}>
            <Plus className="h-4 w-4" /> Create Playlist
          </Button>
        </form>
      </Card>

      {query.isLoading ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState message={extractApiError(query.error)} />
      ) : !query.data?.length ? (
        <EmptyState title="No playlists yet" description="Create a playlist above and add titles from any content page." />
      ) : (
        <div className="space-y-4">
          {query.data.map((pl) => (
            <Card key={pl.id} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-white">{pl.name}</h2>
                    <Badge>
                      {pl.visibility === 'PUBLIC' ? <Globe className="h-3 w-3 mr-1" /> : <Lock className="h-3 w-3 mr-1" />}
                      {pl.visibility}
                    </Badge>
                  </div>
                  {pl.description && <p className="text-xs text-zinc-400 mt-1">{pl.description}</p>}
                </div>
                <Button variant="danger" size="sm" onClick={() => deleteMutation.mutate(pl.id)}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              </div>

              {pl.items.length === 0 ? (
                <p className="text-xs text-zinc-500">No titles added yet.</p>
              ) : (
                <div className="divide-y divide-zinc-800">
                  {pl.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between py-2.5 text-sm">
                      <Link href={`/content/${item.content.id}`} className="text-zinc-200 hover:text-red-400 font-medium">
                        {item.content.title}
                      </Link>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeItemMutation.mutate({ playlistId: pl.id, itemId: item.id })}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PlaylistsPage() {
  return (
    <RoleGuard>
      <PlaylistsInner />
    </RoleGuard>
  );
}
