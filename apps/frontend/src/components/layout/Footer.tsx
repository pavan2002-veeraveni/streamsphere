import React from 'react';
import Link from 'next/link';

export function Footer() {
  return (
    <footer className="border-t border-zinc-800/80 bg-obsidian py-10 mt-16">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <p className="text-sm font-semibold text-zinc-200">StreamSphere OTT Educational Platform</p>
          <p className="text-xs text-zinc-500 mt-1">
            Protected Playback Gateway, Entitlement Engine &amp; FastAPI Media Pipeline. Synthetic sandbox data only.
          </p>
        </div>
        <div className="flex flex-wrap gap-5 text-xs text-zinc-400">
          <Link href="/browse" className="hover:text-white">Browse Catalog</Link>
          <Link href="/categories" className="hover:text-white">Categories</Link>
          <Link href="/pricing" className="hover:text-white">Subscription Plans</Link>
          <Link href="/login" className="hover:text-white">Role Portals</Link>
        </div>
      </div>
    </footer>
  );
}
