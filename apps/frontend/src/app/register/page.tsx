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

const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type RegisterForm = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const { register: registerAccount, notify } = useAuth();
  const router = useRouter();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({ resolver: zodResolver(registerSchema) });

  const onSubmit = async (values: RegisterForm) => {
    try {
      await registerAccount(values.fullName, values.email, values.password);
      notify('success', 'Account created! Welcome to StreamSphere.');
      router.push('/');
    } catch (err) {
      notify('error', extractApiError(err));
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <Card className="p-6 space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-white">Create StreamSphere Account</h1>
          <p className="mt-1 text-xs text-zinc-400">Starts on the Free plan; upgrade anytime in Subscription settings.</p>
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1" htmlFor="fullName">Full Name</label>
            <Input id="fullName" placeholder="Alex Rivera" {...register('fullName')} />
            {errors.fullName && <p className="mt-1 text-xs text-red-400">{errors.fullName.message}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1" htmlFor="email">Email</label>
            <Input id="email" type="email" placeholder="alex@example.com" {...register('email')} />
            {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email.message}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1" htmlFor="password">Password</label>
            <Input id="password" type="password" placeholder="At least 8 characters" {...register('password')} />
            {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password.message}</p>}
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Creating Account...' : 'Create Account'}
          </Button>
        </form>
        <p className="text-center text-xs text-zinc-400">
          Already registered? <Link href="/login" className="text-red-400 hover:underline">Sign In</Link>
        </p>
      </Card>
    </div>
  );
}
