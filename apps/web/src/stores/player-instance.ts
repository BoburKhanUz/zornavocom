'use client';

import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import { adsApi } from '@/lib/ads/ads-api';
import { createAdController, type AdController, type AdState } from '@/lib/ads/audio-ad';
import { api } from '@/lib/api';
import { HtmlAudioEngine, type AudioEngineLike, type AudioPrefs } from '@/lib/audio/engine';
import { isAuthed } from './auth';
import { useFreeTier } from './free-tier';
import { createPlayerStore, type PlayerStore } from './player';
import { useSettings } from './settings';
import { useUi } from './ui';

const noopEngine: AudioEngineLike = {
  load: async () => {},
  play: async () => {},
  pause: () => {},
  seek: () => {},
  setVolume: () => {},
  stop: () => {},
  setListeners: () => {},
};

let store: StoreApi<PlayerStore> | null = null;
let engine: HtmlAudioEngine | null = null;
let errorHandler: ((m: string) => void) | null = null;
let sleepHandler: (() => void) | null = null;
let skipLimitHandler: ((details: unknown) => void) | null = null;

/** Skip limiti tugaganda xabar (tarjima qilingan toast + Premium havolasi). */
export const setSkipLimitHandler = (fn: (details: unknown) => void) => {
  skipLimitHandler = fn;
};

/** Pleyer xatolarini UI'da ko'rsatish uchun (tarjima qilingan toast). */
export const setPlayerErrorHandler = (fn: (m: string) => void) => {
  errorHandler = fn;
};

/** Uyqu taymeri ijroni to'xtatganda (tarjima qilingan toast). */
export const setPlayerSleepHandler = (fn: () => void) => {
  sleepHandler = fn;
};

const audioPrefsOf = (s: ReturnType<typeof useSettings.getState>): AudioPrefs => ({
  crossfadeSec: s.crossfadeSec,
  gapless: s.gapless,
  normalize: s.normalize,
  eq: s.eq,
});

let serverStore: StoreApi<PlayerStore> | null = null;
let adController: AdController | null = null;
let adEngine: HtmlAudioEngine | null = null;

/** Treklar orasidagi audio reklama boshqaruvchisi (alohida audio element — asosiy pleyerga tegmaydi). */
export function getAdController(): AdController {
  if (adController) return adController;
  adController = createAdController({
    api: adsApi,
    engine: () => {
      if (typeof window === 'undefined') return noopEngine;
      adEngine ??= new HtmlAudioEngine();
      return adEngine;
    },
    volume: () => {
      const s = store?.getState();
      return { volume: s?.volume ?? 0.8, muted: s?.muted ?? false };
    },
    onStart: () => useUi.getState().setFullPlayer(false),
  });
  return adController;
}

export function useAdState<T>(selector: (s: AdState) => T): T {
  return useStore(getAdController().store, selector);
}

export function getPlayerStore(): StoreApi<PlayerStore> {
  if (store) return store;
  const isBrowser = typeof window !== 'undefined';
  if (!isBrowser && serverStore) return serverStore;
  if (isBrowser) engine = new HtmlAudioEngine();
  const s = createPlayerStore({
    engine: engine ?? noopEngine,
    resolveStream: (track, opts) => api.stream(track.id, opts),
    onSkipLimit: (details) => skipLimitHandler?.(details),
    skipLimitPerHour: () => useFreeTier.getState().skipLimitPerHour,
    canPlay: isAuthed,
    onAuthRequired: () => useUi.getState().openLogin('play'),
    hideExplicit: () => useSettings.getState().hideExplicit,
    onError: (m) => errorHandler?.(m),
    audioPrefs: () => audioPrefsOf(useSettings.getState()),
    onSleep: () => sleepHandler?.(),
    playAd: () => getAdController().playAudioAd(),
    cancelAd: () => adController?.cancel(),
    shuffleOnly: () => useFreeTier.getState().shuffleOnly,
    onPremiumRequired: (reason) => useFreeTier.getState().openUpsell(reason),
  });
  if (engine) {
    const e = engine;
    e.configure(audioPrefsOf(useSettings.getState()));
    useSettings.subscribe((st, prev) => {
      if (
        st.crossfadeSec !== prev.crossfadeSec ||
        st.gapless !== prev.gapless ||
        st.normalize !== prev.normalize ||
        st.eq !== prev.eq
      )
        e.configure(audioPrefsOf(st));
    });
  }
  if (!isBrowser) return (serverStore = s); // serverda hech qachon o'zgarmaydi
  store = s;
  return s;
}

export const getAudioElement = () => engine?.audio ?? null;

/** Joriy ijro spektri (vizualizatorlar uchun; WebAudio grafigi bo'lmasa `null`). */
export const getAudioAnalyser = (): AnalyserNode | null => engine?.requestAnalyser() ?? null;

export function usePlayer<T>(selector: (s: PlayerStore) => T): T {
  return useStore(getPlayerStore(), selector);
}
