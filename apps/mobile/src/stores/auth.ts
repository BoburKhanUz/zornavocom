import type { UserMe } from '@zornavo/shared';
import { create } from 'zustand';
import { api, client, onSessionEnd, type LoginResponse } from '@/api';
import { isApiError } from '@/api/errors';
import { createAuthFlows } from '@/auth/flows';
import { isMfaPendingToken } from '@/auth/mfa';
import { logger } from '@/lib/logger';
import { push } from '@/lib/push';

export type AuthStatus = 'loading' | 'guest' | 'authed';

interface AuthState {
  status: AuthStatus;
  user: UserMe | null;
  /** Kirishdan keyin bajariladigan amal (masalan, bosilgan trekni ijro etish). */
  pendingAction: (() => void) | null;
  /** SEC2-N01: sessiya bor, lekin 2FA tasdiqlanmagan — 2FA ekrani ko'rsatiladi (foydalanuvchi mehmon hisoblanadi). */
  mfaPending: boolean;
  requireMfa(): void;
  /** 2FA ekranidan voz kechish: yarim sessiya serverda ham bekor qilinadi. */
  cancelMfa(): Promise<void>;
  bootstrap(): Promise<void>;
  signedIn(user: UserMe): void;
  setPendingAction(fn: (() => void) | null): void;
  runPendingAction(): void;
  updateName(name: string): Promise<void>;
  /** Erta tinglash nishonlarini ommaviy profilda ko'rsatish (`PATCH /me`). Optimistik; xato bo'lsa qaytariladi va xato otiladi. */
  setShowSupporterBadges(show: boolean): Promise<void>;
  logout(): Promise<void>;
}

/** Nishonlar ommaviy profilda ko'rinadimi: standart — ha (eski API javobida maydon bo'lmasa ham). */
export function supporterBadgesShown(user: Pick<UserMe, 'preferences'> | null | undefined): boolean {
  return user?.preferences?.showSupporterBadges !== false;
}

export const authFlows = createAuthFlows({
  requestPhoneOtp: api.auth.requestPhoneOtp,
  verifyPhoneOtp: api.auth.verifyPhoneOtp,
  emailLogin: api.auth.emailLogin,
  setTokens: (t: LoginResponse) => client.setTokens({ accessToken: t.accessToken, refreshToken: t.refreshToken, expiresIn: t.expiresIn }),
  getMe: api.me.get,
  verifyMfa: api.auth.verifyMfa,
});

const logoutListeners = new Set<() => void>();
/** Chiqishda tozalanadigan holatlar (pleyer, kesh) shu yerga obuna bo'ladi. */
export const onLogout = (fn: () => void) => {
  logoutListeners.add(fn);
  return () => logoutListeners.delete(fn);
};

export const useAuth = create<AuthState>()((set, get) => ({
  status: 'loading',
  user: null,
  pendingAction: null,
  mfaPending: false,

  requireMfa() {
    set({ status: 'guest', user: null, mfaPending: true });
  },

  async cancelMfa() {
    set({ mfaPending: false });
    await client.logout();
  },

  async bootstrap() {
    if (!(await client.hasTokens())) {
      set({ status: 'guest' });
      return;
    }
    // Ilova 2FA tasdiqlanmagan sessiya bilan qayta ochildi — avval 2FA.
    if (isMfaPendingToken(await client.accessToken())) {
      set({ status: 'guest', user: null, mfaPending: true });
      return;
    }
    try {
      set({ status: 'authed', user: await api.me.get() });
    } catch (e) {
      // Tarmoq yo'q bo'lsa sessiyani saqlaymiz (offline rejim); 401 bo'lsa mehmon.
      if (isApiError(e) && e.statusCode === 401) set({ status: 'guest', user: null });
      else set({ status: 'authed' });
      logger.warn('bootstrap /me failed');
    }
  },

  signedIn(user) {
    set({ status: 'authed', user, mfaPending: false });
  },

  setPendingAction(fn) {
    set({ pendingAction: fn });
  },

  runPendingAction() {
    const fn = get().pendingAction;
    set({ pendingAction: null });
    fn?.();
  },

  async updateName(name) {
    const user = await api.me.update({ displayName: name.trim() });
    set({ user });
  },

  async setShowSupporterBadges(show) {
    const prev = get().user;
    if (!prev) return;
    const prefs = prev.preferences ?? { audioQuality: 'auto', privateSession: false, privateSessionExpiresAt: null, showSupporterBadges: true };
    set({ user: { ...prev, preferences: { ...prefs, showSupporterBadges: show } } });
    try {
      set({ user: await api.me.update({ showSupporterBadges: show }) });
    } catch (e) {
      if (get().user?.id === prev.id) set({ user: prev });
      throw e;
    }
  },

  async logout() {
    // Push tokenni token hali amal qilganda o'chiramiz (aks holda chiqqan qurilmaga bildirishnoma kelaveradi).
    await push.unregister();
    await client.logout();
  },
}));

onSessionEnd(() => {
  useAuth.setState({ status: 'guest', user: null, pendingAction: null, mfaPending: false });
  logoutListeners.forEach((l) => l());
});
