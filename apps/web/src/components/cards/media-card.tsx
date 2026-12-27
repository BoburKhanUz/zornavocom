'use client';

import type { PlaySource, TrackSummary } from '@zornavo/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { CoverImage } from '@/components/ui/cover-image';
import { PlayButton } from '@/components/ui/play-button';
import { cn } from '@/lib/utils/cn';
import { usePlayContext } from './use-play-context';

interface MediaCardProps {
  href: string;
  title: string;
  subtitle: ReactNode;
  coverUrl: string | null;
  contextId: string;
  source: PlaySource;
  loadTracks(): Promise<TrackSummary[]>;
  queryKey: readonly unknown[];
  round?: boolean;
  priority?: boolean;
  className?: string;
}

/** Albom / pleylist / artist kartasi: hoverda ko'tariladigan "Tinglash" tugmasi. */
export function MediaCard({
  href,
  title,
  subtitle,
  coverUrl,
  contextId,
  source,
  loadTracks,
  queryKey,
  round,
  priority,
  className,
}: MediaCardProps) {
  const t = useTranslations('a11y');
  const { playing, loading, toggle } = usePlayContext(contextId, source, loadTracks, queryKey);
  return (
    <div
      role="listitem"
      className={cn(
        'group relative snap-start rounded-xl p-2 transition-colors duration-200 hover:bg-white/[0.06] focus-within:bg-white/[0.06] sm:p-3',
        className,
      )}
    >
      <div className="relative">
        <CoverImage
          src={coverUrl}
          alt=""
          rounded={round ? 'full' : 'lg'}
          kind={round ? 'artist' : 'cover'}
          priority={priority}
          className="w-full shadow-[0_8px_24px_-8px_rgb(0_0_0/0.6)]"
        />
        <div
          className={cn(
            'absolute bottom-2 right-2 transition-all duration-200 ease-out',
            playing
              ? 'translate-y-0 opacity-100'
              : 'translate-y-2 opacity-100 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:group-focus-within:translate-y-0 md:group-focus-within:opacity-100',
          )}
        >
          <PlayButton
            playing={playing}
            loading={loading}
            onClick={() => void toggle()}
            label={t('playCollection', { title })}
            size="md"
          />
        </div>
      </div>
      <Link
        href={href}
        className={cn(
          'mt-3 block outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent',
          round && 'text-center',
        )}
      >
        <span className="block truncate text-[15px] font-semibold" title={title}>
          {title}
        </span>
        <span className="mt-1 line-clamp-2 block text-[13px] leading-snug text-fg-2">
          {subtitle}
        </span>
      </Link>
    </div>
  );
}
