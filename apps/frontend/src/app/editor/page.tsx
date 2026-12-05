'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Send } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { ContentItem } from '@/types';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Badge, Button, Card, Input, LoadingState } from '@/components/common/ui';

function EditorInner() {
  const { notify } = useAuth();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [requiredTier, setRequiredTier] = useState<'FREE' | 'BASIC' | 'PRO'>('BASIC');

  const catalogQuery = useQuery({
    queryKey: ['editor', 'catalog'],
    queryFn: async () =>
      (await apiClient.get('/catalog?includeUnpublished=true&limit=50')).data.data as ContentItem[],
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiClient.post('/catalog', {
        title,
        slug: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
        description,
        synopsis: synopsis || description,
        releaseYear: 2026,
        durationSeconds: 2400,
        requiredTier,
        visibility: requiredTier === 'FREE' ? 'PUBLIC' : 'SUBSCRIBER_ONLY',
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setSynopsis('');
      qc.invalidateQueries({ queryKey: ['editor', 'catalog'] });
      notify('success', 'Draft created in catalog');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  const submitReviewMutation = useMutation({
    mutationFn: async (id: string) => apiClient.post(`/catalog/${id}/submit-review`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['editor', 'catalog'] });
      notify('success', 'Submitted for editorial review');
    },
    onError: (err) => notify('error', extractApiError(err)),
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-white flex items-center gap-2">
          <Edit3 className="h-6 w-6 text-red-500" /> Content Editor Portal
        </h1>
        <p className="text-sm text-zinc-400 mt-1">Author metadata, manage tiers, and submit titles for publication.</p>
      </div>

      <Card className="p-5 space-y-4">
        <h2 className="text-base font-semibold text-white">Create New Catalog Title</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <Input placeholder="Content Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <select
            aria-label="Required tier"
            value={requiredTier}
            onChange={(e) => setRequiredTier(e.target.value as 'FREE' | 'BASIC' | 'PRO')}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
          >
            <option value="FREE">FREE Tier</option>
            <option value="BASIC">BASIC Tier</option>
            <option value="PRO">PRO Tier</option>
          </select>
          <Input placeholder="Short description" value={description} onChange={(e) => setDescription(e.target.value)} required />
          <Input placeholder="Detailed synopsis" value={synopsis} onChange={(e) => setSynopsis(e.target.value)} required />
          <Button type="submit" disabled={createMutation.isPending}>Save Draft</Button>
        </form>
      </Card>

      {catalogQuery.isLoading ? (
        <LoadingState />
      ) : (
        <Card className="divide-y divide-zinc-800">
          {catalogQuery.data?.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">{c.title}</span>
                  <Badge tone={c.publicationStatus === 'PUBLISHED' ? 'success' : 'warning'}>
                    {c.publicationStatus}
                  </Badge>
                  <Badge>{c.requiredTier}</Badge>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">{c.description}</p>
              </div>
              {c.publicationStatus === 'DRAFT' && (
                <Button size="sm" variant="secondary" onClick={() => submitReviewMutation.mutate(c.id)}>
                  <Send className="h-3.5 w-3.5" /> Submit for Review
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

export default function EditorPortalPage() {
  return (
    <RoleGuard allowedRoles={['CONTENT_EDITOR', 'ADMIN']}>
      <EditorInner />
    </RoleGuard>
  );
}
