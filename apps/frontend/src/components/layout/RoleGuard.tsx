'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/store/auth-context';
import type { RoleName } from '@/types';
import { Button, LoadingState } from '@/components/common/ui';

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles?: RoleName[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return <LoadingState label="Checking session authorization..." />;
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const allowed = user.roles.some((r) => allowedRoles.includes(r) || r === 'ADMIN');
    if (!allowed) {
      return (
        <div className="mx-auto max-w-lg py-20 text-center">
          <ShieldAlert className="mx-auto h-12 w-12 text-red-500 mb-4" />
          <h1 className="text-xl font-bold text-white">Access Denied</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Your account ({user.email}) does not have the required role ({allowedRoles.join(', ')}) to view this portal.
          </p>
          <Link href="/" className="mt-6 inline-block">
            <Button variant="secondary">Return Home</Button>
          </Link>
        </div>
      );
    }
  }

  return <>{children}</>;
}
