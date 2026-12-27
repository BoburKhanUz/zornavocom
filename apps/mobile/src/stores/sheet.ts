import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';

export type SheetContent =
  /** `fromPlayer` — to'liq pleyer "⋯" tugmasidan: sifat va uyqu taymeri qatorlari ham ko'rsatiladi. */
  | { kind: 'track'; track: TrackSummary; queueIndex?: number; fromPlayer?: boolean }
  | { kind: 'queue' }
  | { kind: 'sleep' }
  | { kind: 'language' }
  | { kind: 'quality' }
  | { kind: 'createPlaylist' };

interface SheetState {
  content: SheetContent | null;
  /** Har bir `open` da oshadi — kontent komponentlari (ichki holati bilan) har ochilishda yangidan boshlanadi. */
  openId: number;
  open(c: SheetContent): void;
  close(): void;
}

export const useSheet = create<SheetState>()((set) => ({
  content: null,
  openId: 0,
  open: (content) => set((s) => ({ content, openId: s.openId + 1 })),
  close: () => set({ content: null }),
}));
