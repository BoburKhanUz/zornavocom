'use client';

import { waveStrandColors } from '@zornavo/brand';
import type { TrackSummary } from '@zornavo/shared';
import { AudioWaveform, Loader2, Play, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { usePlayer } from '@/stores/player-instance';
import { useOqim } from './oqim-store';
import { useCoverPalette } from './sky/cover-palette';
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
  const playing = usePlayer((s) => s.isPlaying);
  const palette = useCoverPalette(track.coverUrl);
  const state = waveCardState({
    flagOn: access.enabled,
    starting,
    activeForTrack: wave?.seed.type === 'track' && wave.seed.id === track.id,
  });
  if (state === 'hidden') return null;
  const free = access.enabled && access.authed && !access.loading && !access.canPlay;
  const strands = waveStrandColors(palette);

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
        title={active ? undefined : t('fromTrackHint')}
        data-testid="player-wave-card"
        className="group relative flex min-h-16 w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-2xl border border-accent/35 px-5 py-2.5 text-center transition hover:border-accent/60 disabled:cursor-default"
        style={{
          background: `linear-gradient(120deg, ${strands[2]}38, ${strands[1]}24 55%, ${strands[2]}2e), rgb(9 9 11 / 0.55)`,
        }}
      >
        <WaveLines strands={strands} moving={active && playing} />
        <span className="relative max-w-full truncate text-[13px] font-semibold text-accent [text-shadow:0_1px_6px_rgb(0_0_0/0.7)]">
          {active ? t('fromTrackActive') : t('fromTrack')}
        </span>
        <span className="relative flex max-w-full items-center gap-2 font-semibold [text-shadow:0_1px_6px_rgb(0_0_0/0.7)]">
          {state === 'starting' ? (
            <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
          ) : active ? (
            <AudioWaveform className="size-4 shrink-0" aria-hidden />
          ) : (
            <Play className="size-4 shrink-0 fill-current" aria-hidden />
          )}
          <span className="truncate">{track.title}</span>
        </span>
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

/** Davri 400 bo'lgan uzluksiz to'lqin chizig'i (`dy` — tik joyi, `amp` — balandligi). */
const wavePath = (dy: number, amp: number) =>
  `M-400 ${dy} ${Array.from({ length: 4 }, () => `q100 ${-amp} 200 0 t200 0`).join(' ')}`;
const LINES = [
  { d: wavePath(34, 34), dur: '9s' },
  { d: wavePath(40, 46), dur: '13s' },
  { d: wavePath(28, 26), dur: '17s' },
];

/** Uch chiziq: oltin (brend) va muqovaning ikki rangi. Faqat to'lqin ijrosida suriladi. */
function WaveLines({ strands, moving }: { strands: readonly string[]; moving: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 400 72"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 size-full [mask-image:linear-gradient(90deg,#000_12%,rgb(0_0_0/0.35)_50%,#000_88%)]"
    >
      {LINES.map((l, i) => (
        <g key={i} transform={`translate(${i * 130} 0)`}>
          <path
            d={l.d}
            fill="none"
            stroke={strands[i]}
            strokeWidth={i === 0 ? 1.8 : 1.5}
            vectorEffect="non-scaling-stroke"
            opacity={0.75}
            className={moving ? 'motion-safe:animate-[zn-wave-strip_linear_infinite]' : undefined}
            style={{ animationDuration: l.dur, animationDirection: i === 1 ? 'reverse' : 'normal' }}
          />
        </g>
      ))}
    </svg>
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
