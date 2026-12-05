import React from 'react';
import Link from 'next/link';
import { Clock, Play } from 'lucide-react';
import { formatDuration, resolveApiMediaUrl } from '@/lib/utils';
import type { ContentItem } from '@/types';
import { Badge } from '@/components/common/ui';

export function ContentCard({ item, reason }: { item: ContentItem; reason?: string }) {
  const tierTone = item.requiredTier === 'PRO' ? 'pro' : item.requiredTier === 'BASIC' ? 'basic' : 'free';
  const poster = resolveApiMediaUrl(item.thumbnailUrl || item.posterUrl);

  return (
    <Link
      href={`/content/${item.id}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/70 transition duration-200 hover:-translate-y-1 hover:border-red-500/60 hover:shadow-xl hover:shadow-red-950/20"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
        {poster ? (
          <img
            src={poster}
            alt={item.title}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-red-950/60 px-4 text-center">
            <span className="text-sm font-semibold text-zinc-300">{item.title}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          <Badge tone={tierTone}>{item.requiredTier}</Badge>
          <Badge>{item.contentType}</Badge>
        </div>
        <div className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-red-600/90 text-white opacity-0 shadow-lg transition group-hover:opacity-100">
          <Play className="h-4 w-4 fill-current" />
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <h3 className="line-clamp-1 text-base font-semibold text-white group-hover:text-red-400 transition">
            {item.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{item.description}</p>
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-zinc-500">
          <span>{item.releaseYear} · {item.ageRating}</span>
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" /> {formatDuration(item.durationSeconds)}
          </span>
        </div>
        {reason && <p className="mt-2 text-[11px] text-amber-400/90 line-clamp-1">{reason}</p>}
      </div>
    </Link>
  );
}
