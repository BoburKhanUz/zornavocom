'use client';

import type { TrackSummary } from '@zornavo/shared';
import { AudioWaveform, Loader2, Play, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useOqim } from './oqim-store';
import { startWaveWithToast, useCurrentWave, useWaveAccess, WaveUpsellHint } from './wave';

export type WaveCardState = 'hidden' | 'idle' | 'starting' | 'active';

/** Holat (sof funksiya — testlanadi). Mehmon ham ko'radi (bosilganda kirish); bepul foydalanuvchi ham — bepul dvigatel. */
export function waveCardState(i: {
  flagOn: boolean;
  starting: boolean;
  activeForTrack: boolean;
}): WaveCardState {
  if (!i.flagOn) return 'hidden';
  if (i.activeForTrack) return 'active';
  return i.starting ? 'starting' : 'idle';
}

/**
 * Pleyer kartasi "Shu trekdan to'lqin" — yagona "To'lqin" funksiyasining kirish nuqtasi (`startWave`). Joriy trek
 * to'xtamaydi — keyingi navbat to'lqin bilan almashtiriladi. Oqim huquqi bo'lmasa — bepul dvigatel (radio) o'sha nom
 * bilan va "Premium bilan to'lqin sizni o'rganadi" taklifi.
 */
export function WaveFromTrack({ track, onNavigate }: { track: TrackSummary; onNavigate?(): void }) {
  const t = useTranslations('oqim');
  const router = useRouter();
  const access = useWaveAccess();
  const starting = useOqim((s) => s.starting);
  const wave = useCurrentWave();
  const state = waveCardState({
    flagOn: access.enabled,
    starting,
    activeForTrack: wave?.seed.type === 'track' && wave.seed.id === track.id,
  });
  if (state === 'hidden') return null;
  const free = access.enabled && access.authed && !access.loading && !access.canPlay;

  const premium = () => {
    onNavigate?.();
    router.push('/premium');
  };
  const start = () => {
    if (state !== 'idle' || access.loading) return;
    void startWaveWithToast({ type: 'track', track }, access, t, premium);
  };
  const active = state === 'active';

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={start}
        disabled={active}
        aria-busy={state === 'starting'}
        data-testid="player-wave-card"
        className="group relative flex w-full items-center gap-3 overflow-hidden rounded-2xl border border-accent/35 bg-[linear-gradient(120deg,rgb(255_255_255/0.06),rgb(250_204_21/0.12))] px-4 py-3 text-left transition hover:border-accent/60 disabled:cursor-default"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-12 size-36 rounded-full bg-accent/20 blur-2xl"
        />
        <span
          className={`grid size-10 shrink-0 place-items-center rounded-full ${active ? 'border border-accent/50 bg-accent/15 text-accent' : 'bg-accent text-black'}`}
        >
          <AudioWaveform className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">
            {active ? t('fromTrackActive') : t('fromTrack')}
          </span>
          <span className="block truncate text-sm text-white/70">
            {active ? t('seedSource', { title: track.title }) : t('fromTrackHint')}
          </span>
        </span>
        {state === 'starting' ? (
          <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
        ) : active ? null : (
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-black transition group-hover:scale-105"
          >
            <Play className="ml-0.5 size-4 fill-current" />
          </span>
        )}
      </button>
      {wave?.engine === 'radio' ? (
        <WaveUpsellHint onNavigate={onNavigate} />
      ) : free ? (
        <button
          type="button"
          onClick={premium}
          data-testid="wave-upsell-idle"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent/90 hover:text-accent"
        >
          <Sparkles className="size-3.5" aria-hidden />
          {t('waveUpsell')}
        </button>
      ) : null}
    </div>
  );
}

/** Pleyer sarlavhasi: to'lqin urug'dan boshlangan bo'lsa (oqim yoki bepul dvigatel) — "To'lqin: {nom}". */
export function WaveSourceLabel({ className }: { className?: string }) {
  const t = useTranslations('oqim');
  const wave = useCurrentWave();
  if (!wave) return null;
  return (
    <div className={className} data-testid="player-wave-source">
      {t('seedSource', { title: wave.seed.title })}
    </div>
  );
}
