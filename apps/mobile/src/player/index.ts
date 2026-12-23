import { useStore } from 'zustand';
import { getOfflineStore } from '@/lib/offline';
import { createOfflinePlaybackWindow } from '@/lib/offline/playbackWindow';
import { createEngine } from './engine';
import { createPlayerStore, type PlayerActions, type PlayerState } from './store';

export const playerEngine = createEngine();
const offlineStore = getOfflineStore();
/** Offline ijro oynasi (faqat native): shifrsiz nusxa faqat joriy + keyingi trek uchun. Web — null. */
export const offlineWindow = offlineStore ? createOfflinePlaybackWindow(offlineStore) : null;
export const playerStore = createPlayerStore({ engine: playerEngine, prepare: offlineWindow ? (item) => offlineWindow.prepare(item) : undefined });

playerEngine.subscribe((e) => playerStore.getState().handleEngineEvent(e));

export function usePlayer<T>(selector: (s: PlayerState & PlayerActions) => T): T {
  return useStore(playerStore, selector);
}

export const useCurrentTrack = () => usePlayer((s) => (s.index >= 0 ? s.queue[s.index] ?? null : null));
export type { QueueItem, RepeatMode } from './types';
