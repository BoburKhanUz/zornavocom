import { useStore } from 'zustand';
import { getOfflineStore } from '@/lib/offline';
import { createOfflinePlaybackWindow } from '@/lib/offline/playbackWindow';
import { useSettings } from '@/stores/settings';
import { listenerApi } from '@/api/listener';
import { createSkipAuthorizer } from '@/features/listener/skipLimit';
import { createEngine } from './engine';
import { createPlayerStore, remoteControlsFor, type PlayerActions, type PlayerState } from './store';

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

// Reklama vaqtida lock screen / bildirishnoma tugmalari: "keyingi" faqat kreativ ruxsat bergach, surish/"oldingi" yo'q.
let remoteKey = '';
playerStore.subscribe((s) => {
  const c = remoteControlsFor(s);
  const key = `${c.next}${c.previous}${c.seek}`;
  if (key === remoteKey) return;
  remoteKey = key;
  void playerEngine.setRemoteControls?.(c).catch(() => undefined);
});

// "Ovozni tenglashtirish" sozlamasi dvigatelga (joriy trekka darhol, keyingilarga trek almashganda)
const applyNormalize = (on: boolean) => void playerEngine.setNormalize?.(on);
applyNormalize(useSettings.getState().normalize);
useSettings.subscribe((s, prev) => {
  if (s.normalize !== prev.normalize) applyNormalize(s.normalize);
});

export function usePlayer<T>(selector: (s: PlayerState & PlayerActions) => T): T {
  return useStore(playerStore, selector);
}

export const useCurrentTrack = () => usePlayer((s) => (s.index >= 0 ? s.queue[s.index] ?? null : null));
export type { QueueItem, RepeatMode } from './types';
