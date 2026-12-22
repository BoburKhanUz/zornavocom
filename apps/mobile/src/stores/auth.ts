import type { UserMe } from '@zornavo/shared';
import { create } from 'zustand';
import { api, client, onSessionEnd, type LoginResponse } from '@/api';
import { isApiError } from '@/api/errors';
import { createAuthFlows } from '@/auth/flows';
import { logger } from '@/lib/logger';
import { push } from '@/lib/push';

export type AuthStatus = 'loading' | 'guest' | 'authed';

interface AuthState {
  status: AuthStatus;
  user: UserMe | null;
  /** Kirishdan keyin bajariladigan amal (masalan, bosilgan trekni ijro etish). */
  pendingAction: (() => void) | null;
  bootstrap(): Promise<void>;
  signedIn(user: UserMe): void;
  setPendingAction(fn: (() => void) | null): void;
  runPendingAction(): void;
  updateName(name: string): Promise<void>;
  logout(): Promise<void>;
}

export const authFlows = createAuthFlows({
  requestPhoneOtp: api.auth.requestPhoneOtp,
  verifyPhoneOtp: api.auth.verifyPhoneOtp,
  emailLogin: api.auth.emailLogin,
  setTokens: (t: LoginResponse) => client.setTokens({ accessToken: t.accessToken, refreshToken: t.refreshToken, expiresIn: t.expiresIn }),
  getMe: api.me.get,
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

  async bootstrap() {
    if (!(await client.hasTokens())) {
      set({ status: 'guest' });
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
    set({ status: 'authed', user });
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

  async logout() {
    // Push tokenni token hali amal qilganda o'chiramiz (aks holda chiqqan qurilmaga bildirishnoma kelaveradi).
    await push.unregister();
    await client.logout();
  },
}));

onSessionEnd(() => {
  useAuth.setState({ status: 'guest', user: null, pendingAction: null });
  logoutListeners.forEach((l) => l());
});
