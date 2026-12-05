'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BarChart3,
  CreditCard,
  Film,
  LayoutDashboard,
  Settings,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import { RoleGuard } from '@/components/layout/RoleGuard';

const ADMIN_LINKS = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/users', label: 'Users & Roles', icon: Users },
  { href: '/admin/catalog', label: 'Catalog', icon: Film },
  { href: '/admin/media', label: 'Media Assets', icon: Video },
  { href: '/admin/uploads', label: 'Uploads', icon: Upload },
  { href: '/admin/processing', label: 'Processing Jobs', icon: Activity },
  { href: '/admin/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/admin/settings', label: 'Settings & Audit', icon: Settings },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:flex-row">
        <aside className="w-full shrink-0 lg:w-60">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 space-y-1">
            <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Admin Portal</p>
            {ADMIN_LINKS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    active ? 'bg-red-600 text-white' : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </RoleGuard>
  );
}
