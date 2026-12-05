'use client';

import React from 'react';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const variants = {
    primary: 'bg-red-600 hover:bg-red-500 text-white shadow-sm shadow-red-900/30',
    secondary: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700',
    ghost: 'bg-transparent hover:bg-zinc-800/80 text-zinc-300',
    danger: 'bg-red-950/80 hover:bg-red-900 text-red-200 border border-red-700/50',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-6 py-3 text-base',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition focus:outline-none focus:ring-2 focus:ring-red-500/60 disabled:opacity-50 disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-xl border border-zinc-800/90 bg-zinc-900/70 backdrop-blur-sm', className)}
      {...props}
    />
  );
}

export function Badge({
  tone = 'default',
  className,
  children,
}: {
  tone?: 'default' | 'pro' | 'basic' | 'free' | 'success' | 'warning' | 'danger';
  className?: string;
  children: React.ReactNode;
}) {
  const tones = {
    default: 'bg-zinc-800 text-zinc-200 border-zinc-700',
    pro: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    basic: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    free: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    success: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    warning: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    danger: 'bg-red-500/15 text-red-300 border-red-500/40',
  };
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-lg border border-zinc-700 bg-zinc-950/90 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500',
        className,
      )}
      {...props}
    />
  );
}

export function LoadingState({ label = 'Loading StreamSphere...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-zinc-400">
      <Loader2 className="h-8 w-8 animate-spin text-red-500 mb-3" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-red-500/30 bg-red-950/20 p-8 text-center">
      <AlertTriangle className="h-8 w-8 text-red-400 mb-3" />
      <p className="text-sm font-medium text-red-200 mb-3">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try Again
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/40 p-10 text-center">
      <Inbox className="h-9 w-9 text-zinc-500 mb-3" />
      <h3 className="text-base font-semibold text-zinc-200">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-zinc-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
