import type { UserMe } from '@zornavo/shared';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { isSessionDenied } from '@/lib/api/http';
import { isMfaRequiredError } from '@/lib/auth/mfa';
import {
  hasSessionCookie,
  markAccessIssued,
  readCachedUser,
  writeCachedUser,
} from '@/lib/auth/session-cache';

/** Server/tarmoq uzilsa sessiya qayta so'raladigan oraliqlar (deploy paytidagi qisqa uzilish ham qoplanadi). */
const RETRY_MS = [2000, 5000, 10_000, 20_000];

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
export const useAuth = create<AuthState>()((set, get) => ({
  user: null,
  status: 'unknown',
  mfaPending: false,
  async bootstrap() {
    // Avval oxirgi ma'lum foydalanuvchi ko'rinadi, server javobi kelgach yangilanadi.
    const cached = readCachedUser();
    if (cached && get().status === 'unknown') set({ user: cached, status: 'authenticated' });
    for (let i = 0; ; i++) {
      const before = get().user;
      try {
        const user = await api.me();
        // Kutish davomida chiqilgan yoki boshqa hisobga kirilgan bo'lsa eski javob tashlanadi.
        if (get().user === before) set({ user, status: 'authenticated', mfaPending: false });
        return;
      } catch (e) {
        if (get().user !== before) return;
        // Faqat server "sessiya yo'q" desa chiqariladi; uzilishda kutib qayta so'raladi.
        if (isSessionDenied(e) || !hasSessionCookie() || (i >= RETRY_MS.length && !cached)) {
          set({ user: null, status: 'anonymous', mfaPending: isMfaRequiredError(e) });
          return;
        }
        if (i >= RETRY_MS.length) return;
        await new Promise((r) => setTimeout(r, RETRY_MS[i]));
        if (get().user !== before) return;
      }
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

// Ko'rinish keshi doim holat bilan bir xil: chiqish, 2FA kutish yoki boshqa hisob — darhol yangilanadi.
useAuth.subscribe((s, prev) => {
  if (s.status === 'unknown' || (s.user === prev.user && s.status === prev.status)) return;
  writeCachedUser(s.status === 'authenticated' ? s.user : null);
  if (s.status === 'anonymous') markAccessIssued(null);
});

export const isAuthed = () => useAuth.getState().status === 'authenticated';
