'use client';

import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import { api } from '@/lib/api';
import { HtmlAudioEngine, type AudioEngineLike, type AudioPrefs } from '@/lib/audio/engine';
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
let sleepHandler: (() => void) | null = null;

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
    audioPrefs: () => audioPrefsOf(useSettings.getState()),
    onSleep: () => sleepHandler?.(),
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

export function usePlayer<T>(selector: (s: PlayerStore) => T): T {
  return useStore(getPlayerStore(), selector);
}
