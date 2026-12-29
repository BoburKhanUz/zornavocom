'use client';

import { useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { ChevronDown, ListMusic, MicVocal, Disc3 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { CoverImage } from '@/components/ui/cover-image';
import { HeartButton } from '@/components/ui/heart-button';
import { IconButton } from '@/components/ui/icon-button';
import { useFocusTrap } from '@/components/ui/modal';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { useLike } from '@/hooks/use-library';
import { OqimTrackActions } from '@/components/oqim/oqim-actions';
import { WaveFromTrack, WaveSourceLabel } from '@/components/oqim/wave-from-track';
import { api } from '@/lib/api';
import { useFlag } from '@/lib/listener-config';
import { qk } from '@/lib/query-keys';
import { usePlayer } from '@/stores/player-instance';
import { useUi } from '@/stores/ui';
import type { TrackSummary } from '@zornavo/shared';
import { ArtistAvatar } from './artist-avatar';
import { PlayerControls } from './controls';
import { LyricsView } from './lyrics-view';
import { NowPlayingMeta } from './now-playing-meta';
import { ProgressBar } from './progress-bar';
import { QueueList } from './queue-panel';
import { SleepTimerButton } from './sleep-timer';
import { VolumeControl } from './volume-control';

function Like({ track }: { track: TrackSummary }) {
  const { liked, toggle } = useLike(track);
  return <HeartButton liked={liked} onToggle={toggle} size="lg" />;
}

function LyricsPane({ track }: { track: TrackSummary }) {
  const t = useTranslations('track');
  const { data, isLoading } = useQuery({
    queryKey: qk.track(track.id),
    queryFn: () => api.track(track.id),
  });
  if (isLoading)
    return (
      <div className="space-y-4 py-8">
        {[60, 80, 50, 70].map((w) => (
          <div key={w} className="skeleton h-7 rounded-md" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  if (!data?.lyrics) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        <MicVocal className="mb-3 size-9 text-white/40" aria-hidden />
        <p className="font-semibold">{t('noLyrics')}</p>
        <p className="mt-1 text-sm text-white/60">{t('noLyricsHint')}</p>
      </div>
    );
  }
  return <LyricsView lyrics={data.lyrics} trackId={track.id} size="lg" />;
}

/** To'liq ekran pleyer: muqova mini pleyerdan "uchib" kattalashadi (shared layout). */
export function FullPlayer() {
  const t = useTranslations('player');
  const tq = useTranslations('queue');
  const open = useUi((s) => s.fullPlayerOpen);
  const rawView = useUi((s) => s.fullPlayerView);
  // Admin "listener.lyrics" bayrog'i o'chiq bo'lsa — matn bo'limi o'rniga navbat.
  const lyricsOn = useFlag('listener.lyrics');
  const view = !lyricsOn && rawView === 'lyrics' ? 'queue' : rawView;
  const setFull = useUi((s) => s.setFullPlayer);
  const track = usePlayer((s) => s.queue[s.index]?.track);
  const color = useDominantColor(track?.coverUrl, '#27272a');
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setFull(false);
  useFocusTrap(open && Boolean(track), ref, close);

  return (
    <AnimatePresence>
      {open && track && (
        <m.div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={t('nowPlaying')}
          initial={{ opacity: 0, y: 60 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 60 }}
          transition={{ type: 'spring', stiffness: 320, damping: 36 }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          dragListener={view === 'cover'}
          onDragEnd={(_e, info) => {
            if (info.offset.y > 140 || info.velocity.y > 600) close();
          }}
          className="fixed inset-0 z-[70] flex flex-col overflow-hidden text-white"
          style={{
            background: `linear-gradient(180deg, ${color} 0%, color-mix(in srgb, ${color} 35%, #09090b) 45%, #09090b 100%)`,
          }}
        >
          <div className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
            <IconButton label={t('collapse')} onClick={close} className="text-white" data-autofocus>
              <ChevronDown className="size-7" aria-hidden />
            </IconButton>
            <div className="min-w-0 text-center">
              <div className="text-xs font-bold uppercase tracking-[0.14em] text-white/80">
                {t('nowPlaying')}
              </div>
              <WaveSourceLabel className="mt-0.5 truncate text-sm font-semibold" />
            </div>
            <SleepTimerButton placement="bottom" className="text-white" />
          </div>

          <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] gap-6 px-6 pb-6 sm:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14 lg:py-6">
            {/* Chap: muqova + boshqaruv */}
            <div
              className={`flex min-h-0 flex-col justify-end gap-6 lg:justify-center ${view !== 'cover' ? 'max-lg:hidden' : ''}`}
            >
              <div className="flex min-h-0 flex-1 items-center justify-center lg:flex-none">
                <m.div
                  layoutId="player-cover"
                  transition={{ type: 'spring', stiffness: 300, damping: 34 }}
                  className="aspect-square w-full max-w-[min(100%,52vh,460px)] overflow-hidden rounded-xl shadow-[0_30px_80px_-20px_rgb(0_0_0/0.7)]"
                >
                  <CoverImage
                    src={track.coverUrl}
                    alt={track.title}
                    className="size-full"
                    rounded="lg"
                    priority
                  />
                </m.div>
              </div>
              <div className="mx-auto w-full max-w-[460px]">
                <div className="flex items-center gap-3">
                  <ArtistAvatar
                    artists={track.artists}
                    coverUrl={track.coverUrl}
                    onNavigate={close}
                  />
                  <div className="min-w-0 flex-1">
                    <NowPlayingMeta track={track} size="lg" onNavigate={close} />
                  </div>
                  <OqimTrackActions size="md" />
                  <Like track={track} />
                </div>
                <ProgressBar className="mt-5 text-white/70 [--zn-range-fill:#fff]" />
                <PlayerControls size="lg" className="mt-3" />
                <div className="mt-5">
                  <WaveFromTrack track={track} onNavigate={close} />
                </div>
                <div className="mt-4 hidden justify-center lg:flex">
                  <VolumeControl />
                </div>
              </div>
            </div>

            {/* O'ng: matn / navbat */}
            <div className={`min-h-0 flex-col lg:flex ${view === 'cover' ? 'hidden' : 'flex'}`}>
              <div className="mb-4 flex items-center justify-between gap-3">
                <Tabs
                  idBase="fp"
                  label={t('nowPlaying')}
                  value={view === 'queue' ? 'queue' : 'lyrics'}
                  onChange={(v) => setFull(true, v)}
                  items={[
                    ...(lyricsOn ? [{ value: 'lyrics' as const, label: t('lyrics') }] : []),
                    { value: 'queue' as const, label: tq('title') },
                  ]}
                />
              </div>
              <div
                {...tabPanelProps('fp', view === 'queue' ? 'queue' : 'lyrics')}
                className="min-h-0 flex-1 overflow-y-auto outline-none"
              >
                {view === 'queue' ? <QueueList /> : <LyricsPane track={track} />}
              </div>
              {/* Mobil: kichik pleyer qatori */}
              <div className="mt-4 lg:hidden">
                <ProgressBar className="text-white/70" />
                <PlayerControls className="mt-1" />
              </div>
            </div>
          </div>

          {/* Mobil pastki tugmalar */}
          <div className="mx-auto flex w-full max-w-md shrink-0 items-center justify-around px-6 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
            <IconButton
              label={t('expand')}
              active={view === 'cover'}
              aria-pressed={view === 'cover'}
              onClick={() => setFull(true, 'cover')}
              className="text-white/80"
            >
              <Disc3 className="size-6" aria-hidden />
            </IconButton>
            {lyricsOn && (
              <IconButton
                label={t('lyrics')}
                active={view === 'lyrics'}
                aria-pressed={view === 'lyrics'}
                onClick={() => setFull(true, 'lyrics')}
                className="text-white/80"
              >
                <MicVocal className="size-6" aria-hidden />
              </IconButton>
            )}
            <IconButton
              label={t('queue')}
              active={view === 'queue'}
              aria-pressed={view === 'queue'}
              onClick={() => setFull(true, 'queue')}
              className="text-white/80"
            >
              <ListMusic className="size-6" aria-hidden />
            </IconButton>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
