import { useStore } from 'zustand';
import { getOfflineStore } from '@/lib/offline';
import { createOfflinePlaybackWindow } from '@/lib/offline/playbackWindow';
import { useSettings } from '@/stores/settings';
import { listenerApi } from '@/api/listener';
import { createSkipAuthorizer } from '@/features/listener/skipLimit';
import { Platform } from 'react-native';
import { createAudioFx } from '@/features/audioFx';
import { nativeAudioFx } from '../../modules/zornavo-audio-fx';
import { createEngine } from './engine';
import { createPlayerStore, type PlayerActions, type PlayerState } from './store';

export const playerEngine = createEngine();
const offlineStore = getOfflineStore();
/** Offline ijro oynasi (faqat native): shifrsiz nusxa faqat joriy + keyingi trek uchun. Web — null. */
export const offlineWindow = offlineStore ? createOfflinePlaybackWindow(offlineStore) : null;
export const playerStore = createPlayerStore({
  engine: playerEngine,
  prepare: offlineWindow ? (item) => offlineWindow.prepare(item) : undefined,
  authorizeSkip: createSkipAuthorizer(listenerApi.stream),
});

playerEngine.subscribe((e) => playerStore.getState().handleEngineEvent(e));

// "Ovozni tenglashtirish" sozlamasi dvigatelga (joriy trekka darhol, keyingilarga trek almashganda)
const applyNormalize = (on: boolean) => void playerEngine.setNormalize?.(on);
applyNormalize(useSettings.getState().normalize);
useSettings.subscribe((s, prev) => {
  if (s.normalize !== prev.normalize) applyNormalize(s.normalize);
});

// Crossfade (native dvigatel: fade-out/fade-in) va ekvalayzer (Android audiofx) — sozlamalardan.
const applyCrossfade = (sec: number) => void playerEngine.setCrossfade?.(sec);
applyCrossfade(useSettings.getState().crossfadeSec);
/** Ekvalayzer: RNTP audio sessiyasi ijro boshlanganda/trek almashganda qayta tekshiriladi. */
export const audioFx = createAudioFx({ platform: Platform.OS, native: nativeAudioFx, nativeEngine: Boolean(playerEngine.setCrossfade) });
audioFx.setPreset(useSettings.getState().eqPreset);
useSettings.subscribe((s, prev) => {
  if (s.crossfadeSec !== prev.crossfadeSec) applyCrossfade(s.crossfadeSec);
  if (s.eqPreset !== prev.eqPreset) audioFx.setPreset(s.eqPreset);
});
playerStore.subscribe((s, prev) => {
  if ((s.status === 'playing' && prev.status !== 'playing') || s.index !== prev.index) audioFx.sync();
});

export function usePlayer<T>(selector: (s: PlayerState & PlayerActions) => T): T {
  return useStore(playerStore, selector);
}

export const useCurrentTrack = () => usePlayer((s) => (s.index >= 0 ? s.queue[s.index] ?? null : null));
export type { QueueItem, RepeatMode } from './types';
