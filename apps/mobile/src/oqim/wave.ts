import {
  waveRoute,
  waveSettings,
  type OqimSettings,
  type TrackSummary,
  type WaveRoute,
  type WaveSeed,
  type WaveSeedType,
} from '@zornavo/shared';
import { useOqim } from './core';

/**
 * "To'lqin" — bitta funksiya, bir nechta kirish nuqtasi (trek menyusi, trek/artist/albom sahifalari, pleyer kartasi).
 * Dvigatel `waveRoute` (packages/shared) bo'yicha: `oqimCanPlay` → oqim urug' bilan (Premium sozlay oladi;
 * `tuning_premium` bepul foydalanuvchi — standart sozlama), aks holda bepul radio dvigateli o'sha urug' va nom bilan
 * + "Premium bilan to'lqin sizni o'rganadi" taklifi. Mehmon — kirish. Sof yadro (testlanadi); runtime — waveRuntime.ts.
 */
export type WaveTarget =
  { type: 'track'; track: TrackSummary } | { type: 'artist' | 'album'; id: string; title: string };
export interface WaveAccess {
  authed: boolean;
  canPlay: boolean;
  canTune: boolean;
}

export const waveSeedOf = (t: WaveTarget): WaveSeed =>
  t.type === 'track'
    ? { type: 'track', id: t.track.id, title: t.track.title }
    : { type: t.type, id: t.id, title: t.title };
/** Kirish nuqtasi yorlig'i (`oqim` nomlar maydoni). */
export const waveLabelKey = (type: WaveSeedType) =>
  type === 'track' ? 'fromTrack' : type === 'artist' ? 'fromArtist' : 'fromAlbum';

export interface WaveDeps {
  oqim: {
    startFromTrack(seed: TrackSummary, settings: OqimSettings): Promise<{ count: number }>;
    startFromSeed(
      seed: WaveSeed & { type: 'artist' | 'album' },
      settings: OqimSettings,
    ): Promise<{ count: number }>;
  };
  /** Bepul dvigatel; muvaffaqiyatda urug' nomi, bo'sh to'plamda `null`. */
  radio: { start(seedType: WaveSeedType, seedId: string): Promise<string | null> };
}

export function createWave(deps: WaveDeps) {
  /** @returns qaysi dvigatel ishladi va treklar keldimi (`login` — hech narsa qilinmadi, chaqiruvchi kirishga yuboradi). */
  async function start(
    target: WaveTarget,
    access: WaveAccess,
  ): Promise<{ route: WaveRoute; started: boolean }> {
    const route = waveRoute(access);
    if (route === 'login') return { route, started: false };
    const seed = waveSeedOf(target);
    if (route === 'oqim') {
      const settings = waveSettings(access.canTune, useOqim.getState().settings);
      const r =
        target.type === 'track'
          ? await deps.oqim.startFromTrack(target.track, settings)
          : await deps.oqim.startFromSeed({ ...seed, type: target.type }, settings);
      return { route, started: target.type === 'track' || r.count > 0 };
    }
    useOqim.setState({ starting: true });
    try {
      return { route, started: (await deps.radio.start(seed.type, seed.id)) !== null };
    } finally {
      useOqim.setState({ starting: false });
    }
  }
  return { start };
}
