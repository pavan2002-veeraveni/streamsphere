'use client';

import React from 'react';
import AdminProcessingPage from '@/app/admin/processing/page';
import AdminUploadsPage from '@/app/admin/uploads/page';
import AdminMediaPage from '@/app/admin/media/page';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { Wrench } from 'lucide-react';

export default function MediaOperationsPortalPage() {
  return (
    <RoleGuard allowedRoles={['MEDIA_OPS', 'ADMIN']}>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-10">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center gap-2">
            <Wrench className="h-6 w-6 text-red-500" /> Media Operations Portal
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Monitor raw media uploads, FastAPI validation/thumbnails, processing queues, and retry failed jobs.
          </p>
        </div>
        <AdminUploadsPage />
        <AdminProcessingPage />
        <AdminMediaPage />
      </div>
    </RoleGuard>
  );
}
