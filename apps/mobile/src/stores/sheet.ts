import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';

export type SheetContent =
  | { kind: 'track'; track: TrackSummary; queueIndex?: number }
  | { kind: 'queue' }
  | { kind: 'sleep' }
  | { kind: 'language' }
  | { kind: 'quality' }
  | { kind: 'createPlaylist' };

interface SheetState {
  content: SheetContent | null;
  open(c: SheetContent): void;
  close(): void;
}

export const useSheet = create<SheetState>()((set) => ({
  content: null,
  open: (content) => set({ content }),
  close: () => set({ content: null }),
}));
