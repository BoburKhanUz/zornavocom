'use client';

import * as m from 'motion/react-m';
import { ChevronUp, ListMusic, Maximize2, MicVocal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { CoverImage } from '@/components/ui/cover-image';
import { HeartButton } from '@/components/ui/heart-button';
import { IconButton } from '@/components/ui/icon-button';
import { PlayPauseIcon } from '@/components/ui/play-button';
import { useLike } from '@/hooks/use-library';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useTrackLyrics } from '@/hooks/use-track-lyrics';
import { cn } from '@/lib/utils/cn';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';
import { useUi } from '@/stores/ui';
import type { TrackSummary } from '@zornavo/shared';
import { PlayerControls } from './controls';
import { NowPlayingMeta } from './now-playing-meta';
import { ProgressBar } from './progress-bar';
import { SleepTimerButton } from './sleep-timer';
import { VolumeControl } from './volume-control';
import { OqimTrackActions } from '@/components/oqim/oqim-actions';

function LikeCurrent({ track, size = 'sm' }: { track: TrackSummary; size?: 'sm' | 'md' | 'lg' }) {
  const { liked, toggle } = useLike(track);
  return <HeartButton liked={liked} onToggle={toggle} size={size} />;
}

export function PlayerCover({
  track,
  className,
  onClick,
  label,
}: {
  track: TrackSummary;
  className?: string;
  onClick?(): void;
  label: string;
}) {
  return (
    <m.button
      type="button"
      layoutId="player-cover"
      onClick={onClick}
      aria-label={label}
      className={cn('group relative shrink-0 overflow-hidden rounded-md shadow-lg', className)}
      transition={{ type: 'spring', stiffness: 300, damping: 34 }}
    >
      <CoverImage src={track.coverUrl} alt="" className="size-full" rounded="md" priority />
      <span className="absolute inset-0 hidden items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100 md:flex">
        <ChevronUp className="size-6" aria-hidden />
      </span>
    </m.button>
  );
}

/**
 * Bir vaqtda faqat bitta `PlayerCover` turadi: ikki pleyer ham sahifada (biri CSS bilan yashirin), bir xil
 * `layoutId` li ikki elementdan ko'rinib turganini motion shaffof qilib qo'yadi.
 */
const DESKTOP = '(min-width: 768px)';

/** Desktop va planshet: pastdagi doimiy pleyer. */
export function PlayerBar() {
  const t = useTranslations('player');
  const track = usePlayer((s) => s.queue[s.index]?.track);
  const queueOpen = useUi((s) => s.queueOpen);
  const fullOpen = useUi((s) => s.fullPlayerOpen);
  const fullView = useUi((s) => s.fullPlayerView);
  const lyrics = useTrackLyrics(track?.id);
  const desktop = useMediaQuery(DESKTOP);
  const { toggleQueue, setFullPlayer } = useUi.getState();

  return (
    <div
      role="region"
      aria-label={t('nowPlaying')}
      className="print:hidden fixed inset-x-0 bottom-0 z-40 hidden h-[var(--player-h)] grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] items-center gap-4 border-t border-white/[0.06] bg-bg/95 px-4 backdrop-blur-xl md:grid lg:px-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        {track ? (
          <>
            {!fullOpen && desktop ? (
              <PlayerCover
                track={track}
                className="size-14"
                onClick={() => setFullPlayer(true, 'cover')}
                label={t('expand')}
              />
            ) : (
              <div className="size-14 shrink-0" />
            )}
            <NowPlayingMeta track={track} />
            <LikeCurrent track={track} />
            <OqimTrackActions />
          </>
        ) : (
          <div className="flex min-w-0 items-center gap-3 text-sm text-fg-3">
            <div className="size-14 shrink-0 rounded-md bg-elevated" />
            <div className="min-w-0">
              <div className="truncate font-medium text-fg-2">{t('nothingPlaying')}</div>
              <div className="truncate text-xs">{t('nothingPlayingHint')}</div>
            </div>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col items-center gap-0.5">
        <PlayerControls />
        <ProgressBar className="max-w-[680px]" />
      </div>

      <div className="flex items-center justify-end gap-0.5">
        {track && <SleepTimerButton />}
        {lyrics && (
          <IconButton
            label={t('lyrics')}
            size="sm"
            active={fullOpen && fullView === 'lyrics'}
            aria-pressed={fullOpen && fullView === 'lyrics'}
            onClick={() => setFullPlayer(!(fullOpen && fullView === 'lyrics'), 'lyrics')}
          >
            <MicVocal className="size-[18px]" aria-hidden />
          </IconButton>
        )}
        <IconButton
          label={t('queue')}
          size="sm"
          active={queueOpen}
          aria-pressed={queueOpen}
          onClick={() => toggleQueue()}
        >
          <ListMusic className="size-[18px]" aria-hidden />
        </IconButton>
        <div className="hidden lg:block">
          <VolumeControl />
        </div>
        <IconButton
          label={t('expand')}
          size="sm"
          disabled={!track}
          onClick={() => setFullPlayer(true, 'cover')}
        >
          <Maximize2 className="size-[18px]" aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}

/** Mobil: pastki menyu ustidagi suzuvchi mini pleyer. */
export function MiniPlayer() {
  const t = useTranslations('player');
  const track = usePlayer((s) => s.queue[s.index]?.track);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const pct = usePlayer((s) => (s.duration ? (s.position / s.duration) * 100 : 0));
  const fullOpen = useUi((s) => s.fullPlayerOpen);
  const desktop = useMediaQuery(DESKTOP);
  if (!track) return null;
  const open = () => useUi.getState().setFullPlayer(true, 'cover');
  return (
    <div className="print:hidden fixed inset-x-2 bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+6px)] z-40 md:hidden">
      <div
        role="region"
        aria-label={t('nowPlaying')}
        className="relative flex h-[var(--mini-player-h)] items-center gap-3 overflow-hidden rounded-xl border border-white/[0.06] bg-elevated/95 pl-2 pr-1 shadow-pop backdrop-blur-xl"
      >
        {!fullOpen && !desktop ? (
          <PlayerCover
            track={track}
            className="size-11 rounded"
            onClick={open}
            label={t('expand')}
          />
        ) : (
          <div className="size-11" />
        )}
        <button type="button" onClick={open} className="min-w-0 flex-1 text-left">
          {/* Nom ko'rinadigan matndan boshlanadi (WCAG 2.5.3), amal — ekran o'quvchi uchun qo'shimcha */}
          <span className="block truncate text-sm font-semibold">{track.title}</span>
          <span className="block truncate text-xs text-fg-2">
            {track.artists.map((a) => a.name).join(', ')}
          </span>
          <span className="sr-only">{t('expand')}</span>
        </button>
        <LikeCurrent track={track} size="md" />
        <button
          type="button"
          aria-label={isPlaying ? t('pause') : t('play')}
          onClick={() => void getPlayerStore().getState().togglePlay()}
          className="flex size-11 items-center justify-center rounded-full text-fg active:scale-90"
        >
          <PlayPauseIcon playing={isPlaying} className="size-6" />
        </button>
        <div
          aria-hidden
          className="absolute inset-x-2 bottom-0 h-[2px] overflow-hidden rounded-full bg-white/10"
        >
          <div
            className="h-full bg-accent transition-[width] duration-300 ease-linear"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
