'use client';

import type { PlaySource, TrackSummary } from '@zornavo/shared';
import { Clock3 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useVisibleTracks } from '@/hooks/use-visible-tracks';
import { cn } from '@/lib/utils/cn';
import type { TrackMenuContext } from '@/stores/context-menu';
import { getPlayerStore } from '@/stores/player-instance';
import { TrackRow } from './track-row';

export interface TrackListProps {
  tracks: TrackSummary[];
  source: PlaySource;
  contextId?: string;
  showAlbum?: boolean;
  showCover?: boolean;
  showPlays?: boolean;
  showHeader?: boolean;
  showIndex?: boolean;
  /** Raqam ustuni mobil ekranda ham ko'rinadi (chartlar). */
  indexOnMobile?: boolean;
  label?: string;
  menuContext?: (track: TrackSummary, index: number) => TrackMenuContext | undefined;
  renderIndex?: (track: TrackSummary, index: number) => ReactNode;
  className?: string;
}

/**
 * Treklar ro'yxati: ↑/↓ bilan yurish (roving tabindex), Enter — ijro, Shift+F10 — menyu.
 * 18+ sozlamasi bo'yicha filtrlanadi.
 */
export function TrackList({
  tracks,
  source,
  contextId,
  showAlbum = true,
  showCover = true,
  showPlays,
  showHeader,
  showIndex = true,
  indexOnMobile,
  label,
  menuContext,
  renderIndex,
  className,
}: TrackListProps) {
  const t = useTranslations();
  const visible = useVisibleTracks(tracks);
  const [focusIndex, setFocusIndex] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  const onPlay = useCallback(
    (i: number) =>
      void getPlayerStore()
        .getState()
        .playQueue(visible, i, source, contextId ?? null),
    [visible, source, contextId],
  );

  const onKeyDown = (e: KeyboardEvent) => {
    const keys: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      Home: -Infinity,
      End: Infinity,
    };
    if (!(e.key in keys)) return;
    if (!(e.target as HTMLElement).matches('[role="listitem"]')) return;
    e.preventDefault();
    const d = keys[e.key]!;
    const next =
      d === -Infinity
        ? 0
        : d === Infinity
          ? visible.length - 1
          : Math.min(visible.length - 1, Math.max(0, focusIndex + d));
    setFocusIndex(next);
    ref.current?.querySelector<HTMLElement>(`[data-row-index="${next}"]`)?.focus();
  };

  return (
    <div className={className}>
      {showHeader && (
        <div
          aria-hidden
          className={cn(
            'mb-2 hidden h-9 items-center gap-3 border-b border-white/8 px-3 text-xs font-semibold uppercase tracking-wider text-fg-3 md:grid',
            showAlbum
              ? 'grid-cols-[2rem_minmax(0,1fr)_minmax(0,0.65fr)_auto]'
              : 'grid-cols-[2rem_minmax(0,1fr)_auto]',
          )}
        >
          <span className="text-center">#</span>
          <span>{t('track.title')}</span>
          {showAlbum && <span>{t('track.album')}</span>}
          {/* O'ng ustunlar qator bilan bir xil kenglikda: [tinglashlar][yurak][davomiylik][…] */}
          <span className="flex items-center justify-end gap-1">
            {showPlays && (
              <span className="mr-2 hidden w-16 text-right lg:block">{t('track.plays')}</span>
            )}
            <span className="w-9" />
            <span className="flex w-11 justify-end">
              <Clock3 className="size-4" />
            </span>
            <span className="w-9" />
          </span>
        </div>
      )}
      <div
        ref={ref}
        role="list"
        aria-label={label ?? t('a11y.trackList')}
        onKeyDown={onKeyDown}
        className="space-y-px"
      >
        {visible.map((track, i) => (
          <TrackRow
            key={`${track.id}-${i}`}
            track={track}
            index={i}
            displayIndex={renderIndex?.(track, i)}
            showAlbum={showAlbum}
            showCover={showCover}
            showPlays={showPlays}
            showIndex={showIndex}
            indexOnMobile={indexOnMobile}
            menuContext={menuContext?.(track, i)}
            onPlay={onPlay}
            tabIndex={i === focusIndex ? 0 : -1}
            onFocusRow={setFocusIndex}
          />
        ))}
      </div>
    </div>
  );
}
