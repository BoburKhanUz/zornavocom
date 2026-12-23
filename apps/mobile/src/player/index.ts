import { useStore } from 'zustand';
import { useSettings } from '@/stores/settings';
import { createEngine } from './engine';
import { createPlayerStore, type PlayerActions, type PlayerState } from './store';

export const playerEngine = createEngine();
export const playerStore = createPlayerStore({ engine: playerEngine });

playerEngine.subscribe((e) => playerStore.getState().handleEngineEvent(e));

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
