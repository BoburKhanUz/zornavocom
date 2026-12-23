'use client';

import { OQIM_DEFAULT_SETTINGS, type TrackSummary } from '@zornavo/shared';
import { AudioWaveform, Loader2, Lock, Play, Radio } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api/errors';
import { useFlag } from '@/lib/listener-config';
import { usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { isOqimPlaying, startOqimFromTrack, useOqim } from './oqim-store';
import { useOqimAccess } from './use-oqim-access';

export type WaveCardState = 'hidden' | 'idle' | 'starting' | 'active' | 'locked';

/** Holat (sof funksiya — testlanadi). Mehmon ham ko'radi (bosilganda kirish), Premium yopiq bo'lsa — qulf. */
export function waveCardState(i: { flagOn: boolean; locked: boolean; starting: boolean; activeForTrack: boolean }): WaveCardState {
  if (!i.flagOn) return 'hidden';
  if (i.activeForTrack) return 'active';
  if (i.locked) return 'locked';
  return i.starting ? 'starting' : 'idle';
}

/**
 * "Shu trekdan to'lqin": joriy trekdan "Mening to'lqinim" oqimi. Joriy trek to'xtamaydi — keyingi navbat oqim bilan
 * almashtiriladi. Kirish — oqimning mavjud qoidasi (`oqimCanPlay`); bepul foydalanuvchi standart sozlama bilan.
 */
export function WaveFromTrack({ track, onNavigate }: { track: TrackSummary; onNavigate?(): void }) {
  const t = useTranslations('oqim');
  const router = useRouter();
  const flagOn = useFlag('listener.oqim');
  const access = useOqimAccess();
  const starting = useOqim((s) => s.starting);
  const seedId = useOqim((s) => s.seed?.id ?? null);
  const inOqim = usePlayer((s) => isOqimPlaying(s));
  const state = waveCardState({ flagOn, locked: access.authed && !access.loading && !access.canPlay, starting, activeForTrack: inOqim && seedId === track.id });
  if (state === 'hidden') return null;

  const premium = () => {
    onNavigate?.();
    router.push('/premium');
  };
  const start = () => {
    if (state === 'locked') return premium();
    if (state !== 'idle') return;
    if (!access.authed) return useUi.getState().openLogin('play');
    const settings = access.canTune ? useOqim.getState().settings : OQIM_DEFAULT_SETTINGS;
    startOqimFromTrack(track, settings).then(
      () => toast({ message: t('fromTrackStarted', { title: track.title }) }),
      (e: unknown) => {
        if (e instanceof ApiError && e.code === 'PREMIUM_REQUIRED') premium();
        else toast({ message: t('startError'), tone: 'error' });
      },
    );
  };
  const active = state === 'active';
  const Icon = state === 'locked' ? Lock : active ? AudioWaveform : Radio;

  return (
    <button
      type="button"
      onClick={start}
      disabled={active}
      aria-busy={state === 'starting'}
      data-testid="player-wave-card"
      className="group relative flex w-full items-center gap-3 overflow-hidden rounded-2xl border border-accent/35 bg-[linear-gradient(120deg,rgb(255_255_255/0.06),rgb(250_204_21/0.12))] px-4 py-3 text-left transition hover:border-accent/60 disabled:cursor-default"
    >
      <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 size-36 rounded-full bg-accent/20 blur-2xl" />
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${active ? 'border border-accent/50 bg-accent/15 text-accent' : 'bg-accent text-black'}`}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{active ? t('fromTrackActive') : t('fromTrack')}</span>
        <span className="block truncate text-sm text-white/70">
          {active ? t('seedSource', { title: track.title }) : state === 'locked' ? t('lockedHint') : t('fromTrackHint')}
        </span>
      </span>
      {state === 'starting' ? (
        <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      ) : active ? null : (
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-black transition group-hover:scale-105">
          <Play className="ml-0.5 size-4 fill-current" />
        </span>
      )}
    </button>
  );
}

/** Pleyer sarlavhasi: oqim urug' trekdan boshlangan bo'lsa — "To'lqin: {trek}". */
export function WaveSourceLabel({ className }: { className?: string }) {
  const t = useTranslations('oqim');
  const seed = useOqim((s) => s.seed);
  const inOqim = usePlayer((s) => isOqimPlaying(s));
  if (!seed || !inOqim) return null;
  return (
    <div className={className} data-testid="player-wave-source">
      {t('seedSource', { title: seed.title })}
    </div>
  );
}
