import type { UserMe } from '@zornavo/shared';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { isMfaRequiredError } from '@/lib/auth/mfa';

type Status = 'unknown' | 'authenticated' | 'anonymous';

interface AuthState {
  user: UserMe | null;
  status: Status;
  /**
   * SEC2-N01: sessiya bor, lekin 2FA hali tasdiqlanmagan (kirish javobida `mfaRequired` yoki API `403 MFA_REQUIRED`).
   * Bu holatda foydalanuvchi anonim hisoblanadi va 2FA oynasi ko'rsatiladi.
   */
  mfaPending: boolean;
  bootstrap(): Promise<void>;
  setUser(user: UserMe): void;
  requireMfa(): void;
  /** 2FA muvaffaqiyatli: sessiya to'liq. */
  completeMfa(user: UserMe): void;
  /** 2FA oynasidan voz kechish: yarim sessiya bekor qilinadi. */
  cancelMfa(): Promise<void>;
  logout(): Promise<void>;
}

/** Sessiya httpOnly cookie'da; bu yerda faqat foydalanuvchi profili (token yo'q). */
export const useAuth = create<AuthState>()((set) => ({
  user: null,
  status: 'unknown',
  mfaPending: false,
  async bootstrap() {
    try {
      const user = await api.me();
      set({ user, status: 'authenticated', mfaPending: false });
    } catch (e) {
      set({ user: null, status: 'anonymous', mfaPending: isMfaRequiredError(e) });
    }
  },
  setUser: (user) => set({ user, status: 'authenticated', mfaPending: false }),
  requireMfa: () => set({ user: null, status: 'anonymous', mfaPending: true }),
  completeMfa: (user) => set({ user, status: 'authenticated', mfaPending: false }),
  async cancelMfa() {
    try {
      await api.auth.logout();
    } catch {
      // sessiya allaqachon yo'q bo'lishi mumkin
    } finally {
      set({ user: null, status: 'anonymous', mfaPending: false });
    }
  },
  async logout() {
    try {
      await api.auth.logout();
    } finally {
      set({ user: null, status: 'anonymous', mfaPending: false });
    }
  },
}));

export const isAuthed = () => useAuth.getState().status === 'authenticated';
