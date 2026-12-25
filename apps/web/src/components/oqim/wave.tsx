'use client';

import {
  waveRoute,
  waveSettings,
  type TrackSummary,
  type WaveRoute,
  type WaveSeed,
  type WaveSeedType,
} from '@zornavo/shared';
import { AudioWaveform, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { isRadioPlaying, startRadio, useRadio } from '@/components/social/radio';
import { IconButton } from '@/components/ui/icon-button';
import { ApiError } from '@/lib/api/errors';
import { useFlag } from '@/lib/listener-config';
import { usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { isOqimPlaying, startOqimFromSeed, startOqimFromTrack, useOqim } from './oqim-store';
import { useOqimAccess } from './use-oqim-access';
import { openPremiumUpsell } from '@/stores/free-tier';

/**
 * "To'lqin" — bitta funksiya, bir nechta kirish nuqtasi (trek menyusi, trek/artist/albom sahifalari, pleyer kartasi).
 * Dvigatel `waveRoute` (packages/shared) bo'yicha tanlanadi: `oqimCanPlay` → oqim (urug' bilan; Premium sozlay oladi),
 * aks holda bepul radio dvigateli o'sha urug' va nom bilan + "Premium bilan to'lqin sizni o'rganadi" taklifi.
 * Mehmon — kirish oynasi. Tafsilotlar: docs/OQIM.md → "Kirish nuqtalari va marshrut".
 */
export type WaveTarget =
  { type: 'track'; track: TrackSummary } | { type: 'artist' | 'album'; id: string; title: string };
export interface WaveAccess {
  authed: boolean;
  canPlay: boolean;
  canTune: boolean;
  /** Bepul dvigatelda Premium taklifini ko'rsatish (oqim funksiyasi yoqilgan — `listener.oqim`). */
  upsell?: boolean;
}

export const waveSeedOf = (t: WaveTarget): WaveSeed =>
  t.type === 'track'
    ? { type: 'track', id: t.track.id, title: t.track.title }
    : { type: t.type, id: t.id, title: t.title };

/** Kirish nuqtasi yorlig'i (i18n kaliti `oqim.*`). */
export const waveLabelKey = (type: WaveSeedType) =>
  type === 'track' ? 'fromTrack' : type === 'artist' ? 'fromArtist' : 'fromAlbum';

/** Yagona boshlash funksiyasi. @returns qaysi dvigatel ishladi va nechta trek keldi. */
export async function startWave(
  target: WaveTarget,
  access: WaveAccess,
): Promise<{ route: WaveRoute; count: number }> {
  const route = waveRoute(access);
  if (route === 'login') {
    useUi.getState().openLogin('play');
    return { route, count: 0 };
  }
  const seed = waveSeedOf(target);
  if (route === 'oqim') {
    const settings = waveSettings(access.canTune, useOqim.getState().settings);
    const r =
      target.type === 'track'
        ? await startOqimFromTrack(target.track, settings)
        : await startOqimFromSeed({ ...seed, type: target.type }, settings);
    return { route, count: r.count };
  }
  // Bepul dvigatel: oqim sessiyasi (bo'lsa) tugaydi — pleyer manbasi radio bo'ladi.
  useOqim.getState().set({ starting: true });
  try {
    return { route, count: await startRadio(seed.type, seed.id) };
  } finally {
    useOqim.getState().set({ starting: false });
  }
}

type T = (
  key: 'startError' | 'waveUpsell' | 'getPremium' | 'fromTrackStarted',
  values?: { title: string },
) => string;
/**
 * Boshlash + xabarlar. Bepul dvigatel (radio) — xabar taklifning o'zi ("Premium bilan to'lqin sizni o'rganadi"),
 * tugma "Premium olish" (`/premium`); manba nomi "To'lqin: {nom}" pleyerda ko'rinadi. Mobil bilan bir xil.
 */
export async function startWaveWithToast(
  target: WaveTarget,
  access: WaveAccess,
  t: T,
  goPremium: () => void,
): Promise<void> {
  const seed = waveSeedOf(target);
  try {
    const { route, count } = await startWave(target, access);
    if (route === 'login') return;
    if (!count && target.type !== 'track')
      return void toast({ message: t('startError'), tone: 'error' });
    if (route === 'radio' && access.upsell !== false)
      toast({ message: t('waveUpsell'), action: { label: t('getPremium'), onClick: goPremium } });
    else toast({ message: t('fromTrackStarted', { title: seed.title }) });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'PREMIUM_REQUIRED') goPremium();
    else toast({ message: t('startError'), tone: 'error' });
  }
}

/** Hozir ijro etilayotgan to'lqin (qaysi dvigatel bo'lmasin) — urug' va dvigatel. */
export function useCurrentWave(): { engine: 'oqim' | 'radio'; seed: WaveSeed } | null {
  const oqimSeed = useOqim((s) => s.seed);
  const radioSeed = useRadio((s) => s.seed);
  const inOqim = usePlayer((s) => isOqimPlaying(s));
  const inRadio = usePlayer((s) => isRadioPlaying(s));
  if (inOqim && oqimSeed) return { engine: 'oqim', seed: oqimSeed };
  if (inRadio && radioSeed) return { engine: 'radio', seed: radioSeed };
  return null;
}

/**
 * To'lqin huquqlari. `listener.oqim` o'chirilgan bo'lsa ham to'lqin ishlaydi — faqat bepul dvigatelda (radio) va
 * Premium taklifisiz (kirish nuqtalari yo'qolmaydi).
 */
export function useWaveAccess(): WaveAccess & { loading: boolean; enabled: boolean } {
  const enabled = useFlag('listener.oqim');
  const a = useOqimAccess();
  return {
    enabled,
    upsell: enabled,
    authed: a.authed,
    loading: a.loading,
    canPlay: enabled && a.canPlay,
    canTune: enabled && a.canTune,
  };
}

/** Sahifa tugmasi (trek / artist / albom): "Shu trekdan / Artistdan / Albomdan to'lqin". */
export function WaveButton({ target, size = 'lg' }: { target: WaveTarget; size?: 'md' | 'lg' }) {
  const t = useTranslations('oqim');
  const access = useWaveAccess();
  const [busy, setBusy] = useState(false);
  return (
    <IconButton
      label={t(waveLabelKey(target.type))}
      size={size}
      aria-busy={busy || undefined}
      disabled={busy || access.loading}
      data-testid={`wave-button-${target.type}`}
      onClick={async () => {
        setBusy(true);
        await startWaveWithToast(target, access, t, () => openPremiumUpsell('oqim'));
        setBusy(false);
      }}
    >
      <AudioWaveform className="size-6" aria-hidden />
    </IconButton>
  );
}

/** Kichik taklif: bepul dvigatelda ijro etilayotgan to'lqin uchun — "Premium bilan to'lqin sizni o'rganadi". */
export function WaveUpsellHint({
  className,
  onNavigate,
}: {
  className?: string;
  onNavigate?(): void;
}) {
  const t = useTranslations('oqim');
  const wave = useCurrentWave();
  const enabled = useFlag('listener.oqim');
  if (wave?.engine !== 'radio' || !enabled) return null;
  return (
    <button
      type="button"
      data-testid="wave-upsell"
      onClick={() => {
        onNavigate?.();
        openPremiumUpsell('oqim');
      }}
      className={`inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent transition hover:bg-accent/20 ${className ?? ''}`}
    >
      <Sparkles className="size-3.5" aria-hidden />
      {t('waveUpsell')}
    </button>
  );
}
