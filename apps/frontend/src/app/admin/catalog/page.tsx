'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { ContentItem } from '@/types';
import { Badge, Button, Card, Input, LoadingState } from '@/components/common/ui';

export default function AdminCatalogPage() {
  const { notify } = useAuth();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');

  const catalogQuery = useQuery({
    queryKey: ['admin', 'catalog'],
    queryFn: async () =>
      (await apiClient.get('/catalog?includeUnpublished=true&limit=50')).data.data as ContentItem[],
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiClient.post('/catalog', {
        title,
        slug: slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description,
        synopsis: description,
        releaseYear: 2026,
        durationSeconds: 3600,
        requiredTier: 'BASIC',
      }),
    onSuccess: () => {
      setTitle('');
      setSlug('');
      setDescription('');
      qc.invalidateQueries({ queryKey: ['admin', 'catalog'] });
      notify('success', 'Catalog title created as DRAFT');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const publishMutation = useMutation({
    mutationFn: async (id: string) => apiClient.post(`/catalog/${id}/publish`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'catalog'] });
      notify('success', 'Title published');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/catalog/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'catalog'] });
      notify('info', 'Title archived');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Catalog Management</h1>

      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-4"
        >
          <Input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Input placeholder="slug-name" value={slug} onChange={(e) => setSlug(e.target.value)} />
          <Input placeholder="Short description" value={description} onChange={(e) => setDescription(e.target.value)} required />
          <Button type="submit" disabled={createMutation.isPending}>Create Content</Button>
        </form>
      </Card>

      {catalogQuery.isLoading ? (
        <LoadingState />
      ) : (
        <Card className="divide-y divide-zinc-800">
          {catalogQuery.data?.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">{item.title}</span>
                  <Badge tone={item.publicationStatus === 'PUBLISHED' ? 'success' : 'warning'}>
                    {item.publicationStatus}
                  </Badge>
                  <Badge>{item.requiredTier}</Badge>
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">{item.slug}</p>
              </div>
              <div className="flex gap-2">
                {item.publicationStatus !== 'PUBLISHED' && (
                  <Button size="sm" onClick={() => publishMutation.mutate(item.id)}>Publish</Button>
                )}
                <Button size="sm" variant="danger" onClick={() => deleteMutation.mutate(item.id)}>Archive</Button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
