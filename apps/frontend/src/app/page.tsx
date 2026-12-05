'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Flame, Play, Sparkles, Compass } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { ContentItem } from '@/types';
import { ContentCard } from '@/components/catalog/ContentCard';
import { Badge, Button, ErrorState, LoadingState } from '@/components/common/ui';

export default function HomePage() {
  const { user } = useAuth();

  const featuredQuery = useQuery({
    queryKey: ['catalog', 'featured'],
    queryFn: async () => (await apiClient.get('/catalog/featured')).data.data as ContentItem[],
  });

  const trendingQuery = useQuery({
    queryKey: ['catalog', 'trending'],
    queryFn: async () => (await apiClient.get('/catalog/trending')).data.data as ContentItem[],
  });

  const recQuery = useQuery({
    queryKey: ['catalog', 'recommended', user?.id ?? 'guest'],
    queryFn: async () =>
      (await apiClient.get('/catalog/recommended?limit=8')).data.data as {
        algorithm: string;
        isColdStart: boolean;
        items: Array<{ content: ContentItem; reasons: string[] }>;
      },
  });

  const continueQuery = useQuery({
    queryKey: ['playback', 'continue-watching'],
    enabled: Boolean(user),
    queryFn: async () =>
      (await apiClient.get('/playback/continue-watching')).data.data as Array<{
        id: string;
        contentId: string;
        positionSeconds: number;
        completionRatio: number;
        content: ContentItem;
      }>,
  });

  if (featuredQuery.isLoading && trendingQuery.isLoading) {
    return <LoadingState label="Loading StreamSphere catalog..." />;
  }

  if (featuredQuery.isError && trendingQuery.isError) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <ErrorState
          message={`Unable to load catalog from API: ${extractApiError(featuredQuery.error)}`}
          onRetry={() => {
            featuredQuery.refetch();
            trendingQuery.refetch();
          }}
        />
      </div>
    );
  }

  const hero = featuredQuery.data?.[0] ?? trendingQuery.data?.[0];

  return (
    <div className="space-y-12 pb-12">
      {/* Hero Banner */}
      {hero && (
        <section className="relative overflow-hidden border-b border-zinc-800/80 bg-gradient-to-br from-zinc-950 via-zinc-900 to-red-950/40">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
            <div className="max-w-2xl space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="pro">Featured Spotlight</Badge>
                <Badge>{hero.requiredTier} Tier</Badge>
                <Badge>{hero.releaseYear}</Badge>
              </div>
              <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">{hero.title}</h1>
              <p className="text-base text-zinc-300 leading-relaxed">{hero.synopsis || hero.description}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link href={`/watch/${hero.id}`}>
                  <Button size="lg">
                    <Play className="h-4 w-4 fill-current" /> Watch Now
                  </Button>
                </Link>
                <Link href={`/content/${hero.id}`}>
                  <Button variant="secondary" size="lg">Details &amp; Cast</Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6">
        {/* Continue Watching */}
        {user && continueQuery.data && continueQuery.data.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">Continue Watching</h2>
              <Link href="/watch-history" className="text-xs font-medium text-red-400 hover:underline">
                View History
              </Link>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {continueQuery.data.map((entry) => (
                <ContentCard
                  key={entry.id}
                  item={entry.content}
                  reason={`${Math.round(entry.completionRatio * 100)}% watched · Resume at ${entry.positionSeconds}s`}
                />
              ))}
            </div>
          </section>
        )}

        {/* Personalized Recommendations */}
        {recQuery.data && recQuery.data.items.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                <Sparkles className="h-5 w-5 text-amber-400" />
                {recQuery.data.isColdStart ? 'Popular Picks for New Viewers' : 'Recommended For You'}
              </h2>
              <span className="text-xs text-zinc-500">Engine: {recQuery.data.algorithm}</span>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {recQuery.data.items.slice(0, 4).map(({ content, reasons }) => (
                <ContentCard key={content.id} item={content} reason={reasons[0]} />
              ))}
            </div>
          </section>
        )}

        {/* Trending */}
        {trendingQuery.data && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                <Flame className="h-5 w-5 text-red-500" /> Trending Now
              </h2>
              <Link href="/browse" className="flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-white">
                <Compass className="h-3.5 w-3.5" /> Browse All
              </Link>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {trendingQuery.data.map((item) => (
                <ContentCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
