'use client';

import type { TrackSummary } from '@zornavo/shared';
import Link from 'next/link';
import { AiBadge, ExplicitBadge } from '@/components/ui/badges';
import { ArtistLinks } from '@/components/track/artist-links';
import { cn } from '@/lib/utils/cn';

export function NowPlayingMeta({
  track,
  size = 'sm',
  onNavigate,
}: {
  track: TrackSummary;
  size?: 'sm' | 'lg';
  onNavigate?(): void;
}) {
  return (
    <div className="min-w-0">
      <Link
        href={`/track/${track.id}`}
        onClick={onNavigate}
        className={cn(
          'block truncate font-semibold hover:underline',
          size === 'lg' ? 'text-2xl tracking-tight sm:text-3xl' : 'text-sm',
        )}
        title={track.title}
      >
        {track.title}
      </Link>
      <div
        className={cn(
          'mt-0.5 flex min-w-0 items-center gap-1.5 text-fg-2',
          size === 'lg' ? 'text-base' : 'text-xs',
        )}
      >
        {track.explicit && <ExplicitBadge />}
        {track.ai && <AiBadge />}
        <span onClick={onNavigate} className="min-w-0 truncate">
          <ArtistLinks artists={track.artists} />
        </span>
      </div>
    </div>
  );
}
