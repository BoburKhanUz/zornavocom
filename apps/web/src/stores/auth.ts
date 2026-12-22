import type { UserMe } from '@zornavo/shared';
import { create } from 'zustand';
import { api, isApiError } from '@/lib/api';

type Status = 'unknown' | 'authenticated' | 'anonymous';

interface AuthState {
  user: UserMe | null;
  status: Status;
  bootstrap(): Promise<void>;
  setUser(user: UserMe): void;
  logout(): Promise<void>;
}

/** Sessiya httpOnly cookie'da; bu yerda faqat foydalanuvchi profili (token yo'q). */
export const useAuth = create<AuthState>()((set) => ({
  user: null,
  status: 'unknown',
  async bootstrap() {
    try {
      const user = await api.me();
      set({ user, status: 'authenticated' });
    } catch (e) {
      if (!isApiError(e) || e.statusCode === 401 || e.statusCode === 0)
        set({ user: null, status: 'anonymous' });
      else set({ user: null, status: 'anonymous' });
    }
  },
  setUser: (user) => set({ user, status: 'authenticated' }),
  async logout() {
    try {
      await api.auth.logout();
    } finally {
      set({ user: null, status: 'anonymous' });
    }
  },
}));

export const isAuthed = () => useAuth.getState().status === 'authenticated';
