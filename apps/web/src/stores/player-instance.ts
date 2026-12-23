'use client';

import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import { adsApi } from '@/lib/ads/ads-api';
import { createAdController, type AdController, type AdState } from '@/lib/ads/audio-ad';
import { api } from '@/lib/api';
import { HtmlAudioEngine, type AudioEngineLike } from '@/lib/audio/engine';
import { isAuthed } from './auth';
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

/** Pleyer xatolarini UI'da ko'rsatish uchun (tarjima qilingan toast). */
export const setPlayerErrorHandler = (fn: (m: string) => void) => {
  errorHandler = fn;
};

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
    resolveStream: (track) => api.stream(track.id),
    canPlay: isAuthed,
    onAuthRequired: () => useUi.getState().openLogin('play'),
    hideExplicit: () => useSettings.getState().hideExplicit,
    onError: (m) => errorHandler?.(m),
    playAd: () => getAdController().playAudioAd(),
    cancelAd: () => adController?.cancel(),
  });
  if (!isBrowser) return (serverStore = s); // serverda hech qachon o'zgarmaydi
  store = s;
  return s;
}

export const getAudioElement = () => engine?.audio ?? null;

export function usePlayer<T>(selector: (s: PlayerStore) => T): T {
  return useStore(getPlayerStore(), selector);
}
