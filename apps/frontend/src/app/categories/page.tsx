'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Tag } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import type { Category, Genre } from '@/types';
import { Badge, Card, ErrorState, LoadingState } from '@/components/common/ui';

export default function CategoriesPage() {
  const query = useQuery({
    queryKey: ['categories'],
    queryFn: async () =>
      (await apiClient.get('/categories')).data.data as { categories: Category[]; genres: Genre[] },
  });

  if (query.isLoading) return <LoadingState />;
  if (query.isError) return <div className="mx-auto max-w-4xl p-6"><ErrorState message={extractApiError(query.error)} /></div>;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-10">
      <section className="space-y-4">
        <h1 className="text-3xl font-bold text-white flex items-center gap-2">
          <FolderKanban className="h-6 w-6 text-red-500" /> Categories
        </h1>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {query.data?.categories.map((cat) => (
            <Link key={cat.id} href={`/browse?category=${cat.slug}`}>
              <Card className="p-5 hover:border-red-500/60 transition h-full">
                <h2 className="text-lg font-semibold text-white">{cat.name}</h2>
                <p className="mt-1 text-xs text-zinc-400">{cat.description || `Explore ${cat.name} titles`}</p>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-white flex items-center gap-2">
          <Tag className="h-5 w-5 text-amber-400" /> Genres
        </h2>
        <div className="flex flex-wrap gap-3">
          {query.data?.genres.map((g) => (
            <Link key={g.id} href={`/browse?genre=${g.slug}`}>
              <Badge className="px-4 py-1.5 text-sm hover:border-red-500">{g.name}</Badge>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
