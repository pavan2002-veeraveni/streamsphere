'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient, extractApiError } from '@/services/api';
import type { Category, ContentItem, Genre } from '@/types';
import { ContentCard } from '@/components/catalog/ContentCard';
import { Button, EmptyState, ErrorState, Input, LoadingState } from '@/components/common/ui';

export default function BrowsePage() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [genre, setGenre] = useState('');
  const [tier, setTier] = useState('');
  const [sort, setSort] = useState('popular');
  const [page, setPage] = useState(1);

  const catsQuery = useQuery({
    queryKey: ['categories'],
    queryFn: async () =>
      (await apiClient.get('/categories')).data.data as { categories: Category[]; genres: Genre[] },
  });

  const catalogQuery = useQuery({
    queryKey: ['catalog', 'browse', q, category, genre, tier, sort, page],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      if (genre) params.set('genre', genre);
      if (tier) params.set('tier', tier);
      params.set('sort', sort);
      params.set('page', String(page));
      params.set('limit', '12');
      const res = await apiClient.get(`/catalog?${params.toString()}`);
      return res.data as { data: ContentItem[]; meta: { page: number; totalPages: number; total: number } };
    },
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white">Browse Catalog</h1>
        <p className="mt-1 text-sm text-zinc-400">Filter movies, series, and documentaries by category, genre, or subscription tier.</p>
      </div>

      <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Input
          placeholder="Search title or keyword..."
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
        >
          <option value="">All Categories</option>
          {catsQuery.data?.categories.map((c) => (
            <option key={c.id} value={c.slug}>{c.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter by genre"
          value={genre}
          onChange={(e) => {
            setGenre(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
        >
          <option value="">All Genres</option>
          {catsQuery.data?.genres.map((g) => (
            <option key={g.id} value={g.slug}>{g.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter by tier"
          value={tier}
          onChange={(e) => {
            setTier(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
        >
          <option value="">All Tiers</option>
          <option value="FREE">Free</option>
          <option value="BASIC">Basic</option>
          <option value="PRO">Pro</option>
        </select>
        <select
          aria-label="Sort order"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
        >
          <option value="popular">Most Popular</option>
          <option value="newest">Newest First</option>
          <option value="title">Title (A–Z)</option>
        </select>
      </div>

      {catalogQuery.isLoading ? (
        <LoadingState />
      ) : catalogQuery.isError ? (
        <ErrorState message={extractApiError(catalogQuery.error)} onRetry={() => catalogQuery.refetch()} />
      ) : !catalogQuery.data?.data.length ? (
        <EmptyState
          title="No matching titles"
          description="Try clearing your search or selecting a different category/tier filter."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setQ('');
                setCategory('');
                setGenre('');
                setTier('');
              }}
            >
              Reset Filters
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {catalogQuery.data.data.map((item) => (
              <ContentCard key={item.id} item={item} />
            ))}
          </div>
          <div className="flex items-center justify-between pt-4">
            <span className="text-xs text-zinc-400">
              Page {catalogQuery.data.meta.page} of {catalogQuery.data.meta.totalPages} ({catalogQuery.data.meta.total} titles)
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= catalogQuery.data.meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
