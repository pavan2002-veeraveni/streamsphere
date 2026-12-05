'use client';

import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { UploadCloud } from 'lucide-react';
import { apiClient, extractApiError } from '@/services/api';
import { useAuth } from '@/store/auth-context';
import type { ContentItem } from '@/types';
import { Button, Card, Input } from '@/components/common/ui';

export default function AdminUploadsPage() {
  const { notify } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [contentId, setContentId] = useState('');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const catalogQuery = useQuery({
    queryKey: ['catalog', 'all-for-upload'],
    queryFn: async () =>
      (await apiClient.get('/catalog?includeUnpublished=true&limit=50')).data.data as ContentItem[],
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Choose a media file first');
      setUploadStatus('Initializing upload session...');
      const initRes = await apiClient.post('/media/uploads', {
        contentId: contentId || undefined,
        originalFilename: file.name,
        mimeType: file.type || 'video/mp4',
        expectedSizeBytes: file.size || 1024,
      });
      const { uploadSessionId } = initRes.data.data;

      setUploadStatus('Uploading binary to private storage...');
      const buf = await file.arrayBuffer();
      await apiClient.put(`/media/uploads/${uploadSessionId}/binary`, buf, {
        headers: { 'Content-Type': 'application/octet-stream' },
      });

      setUploadStatus('Completing upload & enqueueing processing job...');
      const completeRes = await apiClient.post(`/media/uploads/${uploadSessionId}/complete`, {
        processSynchronously: true,
      });
      return completeRes.data.data;
    },
    onSuccess: (data) => {
      setUploadStatus(`Queued/Processed Job: ${data.processingJob.id} (${data.processingJob.status})`);
      notify('success', 'Media uploaded and queued for processing');
    },
    onError: (err) => {
      setUploadStatus(null);
      notify('error', extractApiError(err));
    },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Upload Media Asset</h1>
      <Card className="p-6 space-y-4 max-w-xl">
        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1">Attach to Catalog Title (Optional)</label>
          <select
            aria-label="Attach to content"
            value={contentId}
            onChange={(e) => setContentId(e.target.value)}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
          >
            <option value="">None (Standalone Asset)</option>
            {catalogQuery.data?.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1">Media File (.mp4, .webm)</label>
          <Input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>

        <Button
          disabled={!file || uploadMutation.isPending}
          onClick={() => uploadMutation.mutate()}
        >
          <UploadCloud className="h-4 w-4" />
          {uploadMutation.isPending ? 'Uploading...' : 'Upload & Start Processing'}
        </Button>

        {uploadStatus && (
          <p className="rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-xs text-zinc-200">{uploadStatus}</p>
        )}
      </Card>
    </div>
  );
}
