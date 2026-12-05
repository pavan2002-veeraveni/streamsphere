'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Clock, ListPlus, Lock, Play, Star } from 'lucide-react';
import { formatDuration, resolveApiMediaUrl } from '@/lib/utils';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { ContentItem, Playlist } from '@/types';
import { ContentCard } from '@/components/catalog/ContentCard';
import { Badge, Button, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function ContentDetailsPage() {
  const params = useParams<{ id: string }>();
  const { user, notify } = useAuth();
  const [selectedPlaylist, setSelectedPlaylist] = useState('');

  const detailQuery = useQuery({
    queryKey: ['catalog', 'detail', params.id],
    queryFn: async () => (await apiClient.get(`/catalog/${params.id}`)).data.data as ContentItem,
  });

  const similarQuery = useQuery({
    queryKey: ['catalog', 'similar', params.id],
    queryFn: async () => (await apiClient.get(`/catalog/${params.id}/similar`)).data.data as ContentItem[],
  });

  const playlistsQuery = useQuery({
    queryKey: ['playlists', 'mine'],
    enabled: Boolean(user),
    queryFn: async () => (await apiClient.get('/playlists')).data.data as Playlist[],
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      await apiClient.post(`/playlists/${selectedPlaylist}/items`, { contentId: detailQuery.data!.id });
    },
    onSuccess: () => notify('success', 'Added to playlist'),
    onError: (err) => notify('error', extractApiError(err)),
  });

  if (detailQuery.isLoading) return <LoadingState label="Loading title details..." />;
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <ErrorState message={extractApiError(detailQuery.error)} />
      </div>
    );
  }

  const item = detailQuery.data;
  const poster = resolveApiMediaUrl(item.posterUrl || item.thumbnailUrl);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-12">
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 aspect-video lg:aspect-[3/4]">
            {poster ? (
              <img src={poster} alt={item.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-zinc-400">{item.title}</div>
            )}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={item.requiredTier === 'PRO' ? 'pro' : item.requiredTier === 'BASIC' ? 'basic' : 'free'}>
              Requires {item.requiredTier} Plan
            </Badge>
            <Badge>{item.contentType}</Badge>
            <Badge>{item.ageRating}</Badge>
            <Badge>{item.language.toUpperCase()}</Badge>
          </div>

          <h1 className="text-3xl font-extrabold text-white sm:text-4xl">{item.title}</h1>
          <p className="text-base text-zinc-300 leading-relaxed">{item.synopsis}</p>

          <div className="flex flex-wrap gap-6 text-sm text-zinc-400">
            <span className="flex items-center gap-1.5"><Clock className="h-4 w-4 text-zinc-500" /> {formatDuration(item.durationSeconds)}</span>
            <span>Released {item.releaseYear}</span>
            {item.metadata?.imdbRating && (
              <span className="flex items-center gap-1 text-amber-400"><Star className="h-4 w-4 fill-current" /> {item.metadata.imdbRating}</span>
            )}
            {item.metadata?.director && <span>Director: <strong className="text-zinc-200">{item.metadata.director}</strong></span>}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link href={user ? `/watch/${item.id}` : '/login'}>
              <Button size="lg">
                {user ? <Play className="h-4 w-4 fill-current" /> : <Lock className="h-4 w-4" />}
                {user ? 'Watch Protected Stream' : 'Sign In to Watch'}
              </Button>
            </Link>

            {user && playlistsQuery.data && playlistsQuery.data.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Choose playlist"
                  value={selectedPlaylist}
                  onChange={(e) => setSelectedPlaylist(e.target.value)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-200"
                >
                  <option value="">Select playlist...</option>
                  {playlistsQuery.data.map((pl) => (
                    <option key={pl.id} value={pl.id}>{pl.name}</option>
                  ))}
                </select>
                <Button
                  variant="secondary"
                  disabled={!selectedPlaylist || addMutation.isPending}
                  onClick={() => addMutation.mutate()}
                >
                  <ListPlus className="h-4 w-4" /> Add
                </Button>
              </div>
            )}
          </div>

          {item.cast && item.cast.length > 0 && (
            <Card className="p-4 space-y-2">
              <h2 className="text-sm font-semibold text-white">Cast &amp; Credits</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {item.cast.map((c) => (
                  <div key={c.id} className="text-xs text-zinc-300">
                    <span className="font-medium text-white">{c.personName}</span> — {c.roleName}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      {similarQuery.data && similarQuery.data.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-white">Similar Titles</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {similarQuery.data.map((sim) => (
              <ContentCard key={sim.id} item={sim} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
