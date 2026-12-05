'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/store/auth-context';
import { extractApiError } from '@/services/api';
import { Button, Card, Input } from '@/components/common/ui';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginForm = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { label: 'Pro Viewer', email: 'viewer.pro@streamsphere.local' },
  { label: 'Expired Viewer', email: 'viewer.expired@streamsphere.local' },
  { label: 'Content Editor', email: 'editor@streamsphere.local' },
  { label: 'Media Ops', email: 'ops@streamsphere.local' },
  { label: 'Support', email: 'support@streamsphere.local' },
  { label: 'Admin', email: 'admin@streamsphere.local' },
];

export default function LoginPage() {
  const { login, notify } = useAuth();
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (values: LoginForm) => {
    try {
      const u = await login(values.email, values.password);
      notify('success', `Welcome back, ${u.fullName}`);
      if (u.roles.includes('ADMIN')) router.push('/admin/dashboard');
      else if (u.roles.includes('CONTENT_EDITOR')) router.push('/editor');
      else if (u.roles.includes('MEDIA_OPS')) router.push('/media-operations');
      else if (u.roles.includes('SUBSCRIPTION_SUPPORT')) router.push('/support');
      else router.push('/');
    } catch (err) {
      notify('error', extractApiError(err));
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 space-y-6">
      <Card className="p-6 space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-white">Sign In to StreamSphere</h1>
          <p className="mt-1 text-xs text-zinc-400">Authenticate to access protected streams, playlists, and role portals.</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1" htmlFor="email">Email</label>
            <Input id="email" type="email" placeholder="viewer.pro@streamsphere.local" {...register('email')} />
            {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email.message}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1" htmlFor="password">Password</label>
            <Input id="password" type="password" placeholder="••••••••" {...register('password')} />
            {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password.message}</p>}
          </div>

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Signing In...' : 'Sign In'}
          </Button>
        </form>

        <p className="text-center text-xs text-zinc-400">
          New to StreamSphere?{' '}
          <Link href="/register" className="text-red-400 hover:underline">Create a Viewer account</Link>
        </p>
      </Card>

      <Card className="p-4 space-y-3">
        <p className="text-xs font-semibold text-zinc-300">Quick-Fill Seeded Demo Accounts (Password: StreamSphere123!)</p>
        <div className="flex flex-wrap gap-2">
          {DEMO_ACCOUNTS.map((acc) => (
            <Button
              key={acc.email}
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setValue('email', acc.email);
                setValue('password', 'StreamSphere123!');
              }}
            >
              {acc.label}
            </Button>
          ))}
        </div>
      </Card>
    </div>
  );
}
