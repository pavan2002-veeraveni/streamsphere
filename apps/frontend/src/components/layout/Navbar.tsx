'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Film,
  History,
  ListVideo,
  LogOut,
  Menu,
  Search,
  Shield,
  Sparkles,
  User as UserIcon,
  Wrench,
  X,
  HeadphonesIcon,
  Edit3,
} from 'lucide-react';
import { useAuth } from '@/store/auth-context';
import { Button } from '@/components/common/ui';

export function Navbar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const roles = user?.roles ?? [];
  const isAdmin = roles.includes('ADMIN');
  const isEditor = roles.includes('CONTENT_EDITOR');
  const isOps = roles.includes('MEDIA_OPS');
  const isSupport = roles.includes('SUBSCRIPTION_SUPPORT');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchTerm.trim()) {
      router.push(`/search?q=${encodeURIComponent(searchTerm.trim())}`);
      setMobileOpen(false);
    }
  };

  const navLinks = [
    { href: '/', label: 'Home' },
    { href: '/browse', label: 'Browse' },
    { href: '/categories', label: 'Categories' },
    { href: '/pricing', label: 'Pricing' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-obsidian/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white">
              <Film className="h-4 w-4" />
            </span>
            <span>
              Stream<span className="text-red-500">Sphere</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1" aria-label="Main Navigation">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  pathname === item.href ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            ))}
            {user && (
              <>
                <Link
                  href="/playlists"
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    pathname.startsWith('/playlists') ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <ListVideo className="h-3.5 w-3.5" /> Playlists
                </Link>
                <Link
                  href="/watch-history"
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    pathname.startsWith('/watch-history') ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <History className="h-3.5 w-3.5" /> History
                </Link>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <form onSubmit={handleSearch} className="hidden sm:flex items-center relative">
            <Search className="absolute left-3 h-4 w-4 text-zinc-500" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search titles..."
              aria-label="Search catalog"
              className="w-44 lg:w-64 rounded-full border border-zinc-800 bg-zinc-900/90 py-1.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
            />
          </form>

          {user ? (
            <div className="hidden md:flex items-center gap-2">
              {isAdmin && (
                <Link href="/admin/dashboard">
                  <Button variant="secondary" size="sm">
                    <Shield className="h-3.5 w-3.5 text-red-400" /> Admin
                  </Button>
                </Link>
              )}
              {(isEditor || isAdmin) && (
                <Link href="/editor">
                  <Button variant="ghost" size="sm">
                    <Edit3 className="h-3.5 w-3.5" /> Editor
                  </Button>
                </Link>
              )}
              {(isOps || isAdmin) && (
                <Link href="/media-operations">
                  <Button variant="ghost" size="sm">
                    <Wrench className="h-3.5 w-3.5" /> Media Ops
                  </Button>
                </Link>
              )}
              {(isSupport || isAdmin) && (
                <Link href="/support">
                  <Button variant="ghost" size="sm">
                    <HeadphonesIcon className="h-3.5 w-3.5" /> Support
                  </Button>
                </Link>
              )}
              <Link href="/subscription">
                <Button variant="ghost" size="sm">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" /> Plan
                </Button>
              </Link>
              <Link href="/profile">
                <Button variant="secondary" size="sm">
                  <UserIcon className="h-3.5 w-3.5" /> {user.fullName.split(' ')[0]}
                </Button>
              </Link>
              <Button variant="ghost" size="sm" onClick={logout} aria-label="Sign out">
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="hidden md:flex items-center gap-2">
              <Link href="/login">
                <Button variant="ghost" size="sm">Sign In</Button>
              </Link>
              <Link href="/register">
                <Button variant="primary" size="sm">Start Watching</Button>
              </Link>
            </div>
          )}

          <button
            className="md:hidden rounded-lg p-2 text-zinc-300 hover:bg-zinc-800"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-zinc-800 bg-obsidian px-4 py-4 md:hidden space-y-3">
          <form onSubmit={handleSearch} className="flex items-center relative">
            <Search className="absolute left-3 h-4 w-4 text-zinc-500" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search titles..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100"
            />
          </form>
          <div className="flex flex-col gap-1">
            {navLinks.map((item) => (
              <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">
                {item.label}
              </Link>
            ))}
            {user ? (
              <>
                <Link href="/playlists" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Playlists</Link>
                <Link href="/watch-history" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Watch History</Link>
                <Link href="/subscription" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Subscription</Link>
                <Link href="/profile" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Profile & Devices</Link>
                {isAdmin && <Link href="/admin/dashboard" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-red-400 hover:bg-zinc-800">Admin Portal</Link>}
                {(isEditor || isAdmin) && <Link href="/editor" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Editor Portal</Link>}
                {(isOps || isAdmin) && <Link href="/media-operations" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Media Ops Portal</Link>}
                {(isSupport || isAdmin) && <Link href="/support" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800">Support Portal</Link>}
                <Button variant="danger" size="sm" onClick={logout} className="mt-2">Sign Out</Button>
              </>
            ) : (
              <div className="flex gap-2 pt-2">
                <Link href="/login" className="flex-1"><Button variant="secondary" className="w-full">Sign In</Button></Link>
                <Link href="/register" className="flex-1"><Button variant="primary" className="w-full">Register</Button></Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
