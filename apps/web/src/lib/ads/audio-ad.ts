import { isSafeAdClickUrl, type ServedAd } from '@zornavo/shared';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AudioEngineLike } from '@/lib/audio/engine';
import type { AdsApi } from './ads-api';

export interface AdState {
  /** Hozir ijro etilayotgan audio reklama (null — reklama yo'q). */
  ad: ServedAd | null;
  /** Audio reklama vaqtida ko'rsatiladigan hamroh banner (`player_cover`). */
  companion: ServedAd | null;
  position: number;
  duration: number;
  playing: boolean;
}

export interface AdController {
  store: StoreApi<AdState>;
  /** Audio reklamani olib ijro etadi; reklama tugaganda/o'tkazilganda yoki bo'lmasa hal bo'ladi. */
  playAudioAd(): Promise<void>;
  cancel(): void;
  skip(): void;
  togglePause(): void;
  /** Bosish qayd etiladi va xavfsiz havola yangi oynada ochiladi. */
  click(ad: ServedAd): Promise<void>;
  /** Banner/hamroh ko'rsatilganini qayd etish (bir marta). */
  trackView(ad: ServedAd, viewedMs: number): Promise<void>;
  canSkip(): boolean;
}

export interface AdControllerDeps {
  api: () => AdsApi;
  engine: () => AudioEngineLike;
  /** Pleyer ovozi (reklama ham shu darajada). */
  volume?: () => { volume: number; muted: boolean };
  openUrl?: (url: string) => void;
  onStart?: () => void;
  now?: () => number;
}

const initial: AdState = { ad: null, companion: null, position: 0, duration: 0, playing: false };

/**
 * Treklar orasidagi audio reklama. Chastota va "reklama yo'q" qarorlari serverda (`adDue`, premium,
 * `ads_enabled`), bu yerda faqat ijro va kuzatuv: impression (to'liq/o'tkazilgan, ko'rilgan ms) va bosish.
 * Impression har doim yuboriladi — server shundagina reklama hisoblagichini nolga tushiradi.
 */
export function createAdController(deps: AdControllerDeps): AdController {
  const store = createStore<AdState>()(() => ({ ...initial }));
  const now = deps.now ?? (() => Date.now());
  const viewed = new Set<string>();
  let finish: ((r: { completed: boolean; skipped: boolean }) => void) | null = null;
  let startedAt = 0;

  const send = (fn: () => Promise<unknown>) => void fn().catch(() => undefined);

  async function trackView(ad: ServedAd, viewedMs: number) {
    if (viewed.has(ad.token)) return;
    viewed.add(ad.token);
    await deps
      .api()
      .impression({
        token: ad.token,
        viewedMs: Math.max(0, Math.round(viewedMs)),
        completed: true,
        skipped: false,
      })
      .catch(() => undefined);
  }

  async function playAudioAd(): Promise<void> {
    cancel();
    let ad: ServedAd | null = null;
    try {
      ad = (await deps.api().next('audio_skip')).ad;
    } catch {
      return;
    }
    if (!ad || ad.format !== 'audio' || !ad.mediaUrl) return;
    const engine = deps.engine();
    const served = ad;
    deps.onStart?.();
    store.setState({
      ad: served,
      companion: null,
      position: 0,
      duration: (served.durationMs ?? 0) / 1000,
      playing: false,
    });
    // Hamroh banner (ixtiyoriy) — reklama ijrosini kutmaydi.
    send(async () => {
      const c = (await deps.api().next('player_cover')).ad;
      if (c && c.mediaUrl && store.getState().ad?.token === served.token)
        store.setState({ companion: c });
    });

    const result = await new Promise<{ completed: boolean; skipped: boolean }>((resolve) => {
      finish = resolve;
      engine.setListeners({
        onTime: (position) => store.setState({ position }),
        onDuration: (duration) => store.setState({ duration }),
        onPlaying: (playing) => store.setState({ playing }),
        onBuffering: () => undefined,
        onEnded: () => resolve({ completed: true, skipped: false }),
        onError: () => resolve({ completed: false, skipped: true }),
      });
      const v = deps.volume?.();
      if (v) engine.setVolume(v.volume, v.muted);
      startedAt = now();
      const type = /\.m3u8(\?|$)/i.test(served.mediaUrl!) ? 'hls' : 'progressive';
      engine
        .load(
          { url: served.mediaUrl!, type, quality: 'normal', expiresAt: null },
          { autoplay: true },
        )
        .catch(() => resolve({ completed: false, skipped: true }));
    });
    finish = null;
    engine.stop();
    const viewedMs = Math.min(now() - startedAt, 3_600_000);
    const companion = store.getState().companion;
    store.setState({ ...initial });
    send(() =>
      deps
        .api()
        .impression({
          token: served.token,
          viewedMs,
          completed: result.completed,
          skipped: result.skipped,
        }),
    );
    if (companion) send(() => trackView(companion, viewedMs));
  }

  function cancel() {
    finish?.({ completed: false, skipped: true });
  }

  function canSkip() {
    const { ad, position } = store.getState();
    if (!ad) return false;
    return ad.skippableAfterMs !== null && position * 1000 >= ad.skippableAfterMs;
  }

  return {
    store,
    playAudioAd,
    cancel,
    canSkip,
    skip() {
      if (canSkip()) cancel();
    },
    togglePause() {
      const engine = deps.engine();
      if (store.getState().playing) engine.pause();
      else void engine.play();
    },
    async click(ad) {
      const r = await deps
        .api()
        .click(ad.token)
        .catch(() => null);
      const url = r?.clickUrl ?? ad.clickUrl;
      if (isSafeAdClickUrl(url))
        (deps.openUrl ?? ((u) => window.open(u, '_blank', 'noopener,noreferrer')))(url);
    },
    trackView,
  };
}
