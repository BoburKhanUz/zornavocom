import { useStore } from 'zustand';
import { listenerApi } from '@/api/listener';
import { createSkipAuthorizer } from '@/features/listener/skipLimit';
import { createEngine } from './engine';
import { createPlayerStore, type PlayerActions, type PlayerState } from './store';

export const playerEngine = createEngine();
export const playerStore = createPlayerStore({ engine: playerEngine, authorizeSkip: createSkipAuthorizer(listenerApi.stream) });

playerEngine.subscribe((e) => playerStore.getState().handleEngineEvent(e));

export function usePlayer<T>(selector: (s: PlayerState & PlayerActions) => T): T {
  return useStore(playerStore, selector);
}

export const useCurrentTrack = () => usePlayer((s) => (s.index >= 0 ? s.queue[s.index] ?? null : null));
export type { QueueItem, RepeatMode } from './types';
