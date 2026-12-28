'use client';

import type { TrackSummary } from '@zornavo/shared';
import { MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  memo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { AiBadge, ExplicitBadge } from '@/components/ui/badges';
import { CoverImage } from '@/components/ui/cover-image';
import { Equalizer } from '@/components/ui/equalizer';
import { HeartButton } from '@/components/ui/heart-button';
import { PlayPauseIcon } from '@/components/ui/play-button';
import { useLike } from '@/hooks/use-library';
import { cn } from '@/lib/utils/cn';
import { formatCompact, formatDuration } from '@/lib/utils/format';
import { useContextMenu, type TrackMenuContext } from '@/stores/context-menu';
import { usePlayer } from '@/stores/player-instance';
import { ArtistLinks } from './artist-links';

export interface TrackRowProps {
  track: TrackSummary;
  index: number;
  /** ko'rsatiladigan raqam (chartlarda o'rin) */
  displayIndex?: ReactNode;
  showCover?: boolean;
  showAlbum?: boolean;
  showPlays?: boolean;
  showIndex?: boolean;
  /** Raqam ustuni mobil ekranda ham (chartlarda o'rin va harakat — asosiy ma'lumot). */
  indexOnMobile?: boolean;
  menuContext?: TrackMenuContext;
  onPlay(index: number): void;
  tabIndex?: number;
  onFocusRow?(index: number): void;
  dragHandle?: ReactNode;
}

const LONG_PRESS_MS = 480;

export const TrackRow = memo(function TrackRow({
  track,
  index,
  displayIndex,
  showCover = true,
  showAlbum = true,
  showPlays = false,
  showIndex = true,
  indexOnMobile = false,
  menuContext,
  onPlay,
  tabIndex = -1,
  onFocusRow,
  dragHandle,
}: TrackRowProps) {
  const t = useTranslations();
  const locale = useLocale();
  const rankOnMobile = showIndex && indexOnMobile;
  const isCurrent = usePlayer((s) => s.queue[s.index]?.track.id === track.id);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const { liked, toggle } = useLike(track);
  const showMenu = useContextMenu((s) => s.show);
  const rowRef = useRef<HTMLDivElement>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);

  const activate = () => (isCurrent ? void togglePlay() : onPlay(index));
  const openMenuAt = (x: number, y: number) =>
    showMenu(track, { x, y }, menuContext, rowRef.current);

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    openMenuAt(e.clientX, e.clientY);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      navigator.vibrate?.(10);
      openMenuAt(e.clientX, e.clientY);
    }, LONG_PRESS_MS);
  };
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      activate();
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      const r = rowRef.current!.getBoundingClientRect();
      openMenuAt(r.left + 48, r.bottom - 8);
    }
  };
  const artistNames = track.artists.map((a) => a.name).join(', ');
  const playing = isCurrent && isPlaying;

  return (
    <div
      ref={rowRef}
      role="listitem"
      tabIndex={tabIndex}
      aria-label={`${track.title} — ${artistNames}`}
      aria-current={isCurrent ? 'true' : undefined}
      data-row-index={index}
      onFocus={(e) => e.target === e.currentTarget && onFocusRow?.(index)}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
      onPointerUp={cancelPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
      onClick={(e) => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        // Desktopda — ikki marta bosish, sensorli ekranda — bir marta
        if (matchMedia('(pointer: coarse)').matches || e.detail === 2) activate();
      }}
      className={cn(
        'group relative grid h-14 select-none items-center gap-3 rounded-md px-2 outline-none transition-colors hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-accent/70 sm:px-3',
        rankOnMobile ? 'grid-cols-[2rem_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]',
        showIndex && 'md:grid-cols-[2rem_minmax(0,1fr)_auto]',
        showAlbum &&
          (showIndex
            ? 'md:grid-cols-[2rem_minmax(0,1fr)_minmax(0,0.65fr)_auto]'
            : 'md:grid-cols-[minmax(0,1fr)_minmax(0,0.65fr)_auto]'),
        isCurrent && 'bg-white/[0.04]',
      )}
    >
      {showIndex && (
        <div
          className={cn(
            'relative h-8 w-8 items-center justify-center md:flex',
            rankOnMobile ? 'flex' : 'hidden',
          )}
        >
          <span
            className={cn(
              'text-sm tabular-nums text-fg-2 group-hover:invisible group-focus-within:invisible',
              isCurrent && 'invisible',
            )}
          >
            {displayIndex ?? index + 1}
          </span>
          {isCurrent && !playing && (
            <span className="absolute text-sm font-semibold text-accent group-hover:invisible">
              {displayIndex ?? index + 1}
            </span>
          )}
          {playing && (
            <span className="absolute group-hover:invisible">
              <Equalizer playing />
            </span>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label={
              playing
                ? t('a11y.pauseTrack', { title: track.title })
                : t('a11y.playTrack', { title: track.title })
            }
            onClick={(e) => {
              e.stopPropagation();
              activate();
            }}
            className="invisible absolute inset-0 flex items-center justify-center text-fg group-hover:visible group-focus-within:visible"
          >
            <PlayPauseIcon playing={playing} className="size-4" />
          </button>
        </div>
      )}

      <div className="flex min-w-0 items-center gap-3">
        {dragHandle}
        {showCover && (
          <div className="relative shrink-0">
            <CoverImage src={track.coverUrl} alt="" className="size-10" rounded="sm" />
            {/* Mobil: raqam o'rniga muqova ustida ekvalayzer */}
            {playing && (
              <span className="absolute inset-0 flex items-center justify-center rounded-sm bg-black/50 md:hidden">
                <Equalizer playing />
              </span>
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Link
              href={`/track/${track.id}`}
              onClick={(e) => e.stopPropagation()}
              tabIndex={-1}
              className={cn(
                'truncate text-[15px] font-medium leading-tight hover:underline',
                isCurrent ? 'text-accent' : 'text-fg',
              )}
              title={track.title}
            >
              {track.title}
            </Link>
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-fg-2">
            {track.explicit && <ExplicitBadge />}
            {track.ai && <AiBadge />}
            <ArtistLinks
              artists={track.artists}
              linkClassName="[&]:focus-visible:outline-offset-0"
            />
          </div>
        </div>
      </div>

      {showAlbum && (
        <div className="hidden min-w-0 text-sm text-fg-2 md:block">
          {track.album && (
            <Link
              href={`/album/${track.album.id}`}
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
              className="block truncate hover:text-fg hover:underline"
              title={track.album.title}
            >
              {track.album.title}
            </Link>
          )}
        </div>
      )}

      <div className="flex items-center gap-0.5 sm:gap-1">
        {showPlays && (
          <span className="mr-2 hidden w-16 text-right text-sm tabular-nums text-fg-2 lg:block">
            {formatCompact(track.playCount, locale)}
          </span>
        )}
        <HeartButton liked={liked} onToggle={toggle} size="sm" subtle />
        <span className="hidden w-11 text-right text-sm tabular-nums text-fg-2 sm:block">
          {formatDuration(track.durationSec)}
        </span>
        <button
          type="button"
          aria-label={t('menu.moreFor', { title: track.title })}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            showMenu(track, { x: r.right - 256, y: r.bottom + 4 }, menuContext, e.currentTarget);
          }}
          className="inline-flex size-9 items-center justify-center rounded-full text-fg-2 transition-opacity hover:bg-white/8 hover:text-fg md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 md:focus-visible:opacity-100"
        >
          <MoreHorizontal className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
});
