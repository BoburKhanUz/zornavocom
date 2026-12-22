import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  tone?: 'default' | 'error';
  action?: { label: string; onClick: () => void };
  durationMs: number;
}

interface ToastState {
  toasts: Toast[];
  show(t: Omit<Toast, 'id' | 'durationMs'> & { durationMs?: number }): number;
  dismiss(id: number): void;
}

let seq = 0;
export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  show(t) {
    const id = ++seq;
    const toast: Toast = { durationMs: t.action ? 6000 : 3500, ...t, id };
    set((s) => ({ toasts: [...s.toasts.slice(-2), toast] }));
    setTimeout(() => get().dismiss(id), toast.durationMs);
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

export const toast = (t: Parameters<ToastState['show']>[0]) => useToasts.getState().show(t);
