import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';

export interface TrackMenuContext {
  /** foydalanuvchi pleylisti ichida bo'lsa — "olib tashlash" bandi */
  playlistId?: string;
  onRemove?: () => void;
  /** Sudrab tartiblashning klaviatura/menyu muqobili (birinchi/oxirgi elementda berilmaydi). */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** I-9: trek sahifasidagi "Pleylistga qo'shish" tugmasi menyuni to'g'ridan-to'g'ri pleylistlar ro'yxatida ochadi. */
  initialView?: 'playlists';
}

interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  track: TrackSummary | null;
  ctx: TrackMenuContext;
  returnFocus: HTMLElement | null;
  show(
    track: TrackSummary,
    pos: { x: number; y: number },
    ctx?: TrackMenuContext,
    returnFocus?: HTMLElement | null,
  ): void;
  close(): void;
}

export const useContextMenu = create<ContextMenuState>()((set, get) => ({
  open: false,
  x: 0,
  y: 0,
  track: null,
  ctx: {},
  returnFocus: null,
  show: (track, pos, ctx = {}, returnFocus = null) =>
    set({ open: true, track, x: pos.x, y: pos.y, ctx, returnFocus }),
  close: () => {
    const rf = get().returnFocus;
    set({ open: false, returnFocus: null });
    rf?.focus?.();
  },
}));
