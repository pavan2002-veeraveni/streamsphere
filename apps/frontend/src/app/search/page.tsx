'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import type { ContentItem } from '@/types';
import { ContentCard } from '@/components/catalog/ContentCard';
import { EmptyState, ErrorState, Input, LoadingState } from '@/components/common/ui';

function SearchInner() {
  const sp = useSearchParams();
  const initialQ = sp.get('q') ?? '';
  const [q, setQ] = useState(initialQ);

  const query = useQuery({
    queryKey: ['catalog', 'search', q],
    queryFn: async () =>
      (await apiClient.get(`/catalog?q=${encodeURIComponent(q)}&limit=24`)).data.data as ContentItem[],
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Search className="h-5 w-5 text-red-500" /> Search Catalog
        </h1>
        <div className="w-full sm:w-80">
          <Input placeholder="Search titles..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {query.isLoading ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState message={extractApiError(query.error)} />
      ) : !query.data?.length ? (
        <EmptyState title="No results found" description={`No titles matched "${q}".`} />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {query.data.map((item) => (
            <ContentCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <SearchInner />
    </Suspense>
  );
}
