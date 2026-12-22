import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'default' | 'error' | 'success';
  durationMs?: number;
}

interface ToastState {
  current: Toast | null;
  show(t: Omit<Toast, 'id'>): void;
  dismiss(id?: number): void;
}

let id = 0;

/** Bitta vaqtda bitta toast (Spotify uslubi): yangisi eskisini almashtiradi. */
export const useToast = create<ToastState>()((set, get) => ({
  current: null,
  show: (t) => set({ current: { ...t, id: ++id } }),
  dismiss: (tid) => {
    if (tid === undefined || get().current?.id === tid) set({ current: null });
  },
}));

export const toast = (t: Omit<Toast, 'id'>) => useToast.getState().show(t);
