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
  /**
   * Optimistik + ketma-ket (latest-wins): bir vaqtda bitta PATCH; saqlash davomidagi bosishlar navbatga turadi va
   * faqat oxirgisi yuboriladi. Xato bo'lsa — oxirgi server tasdiqlagan qiymatga qaytariladi.
   * `saved` — so'rov yuborildi va qabul qilindi; `unchanged` — oxirgi tanlov server holati bilan bir xil (so'rov shart
   * emas); `superseded` — keyingi bosish bu tanlovni almashtirdi.
   */
  setShowSupporterBadges(show: boolean): Promise<SupporterBadgesSaveResult>;
  /** Shaxsiy tavsiyalar (`PATCH /me`): cheklovni server qo'llaydi. Optimistik emas — server tasdig'idan keyin o'zgaradi. */
  setPersonalizedRecommendations(on: boolean): Promise<void>;
  logout(): Promise<void>;
}

/** Nishonlar ommaviy profilda ko'rinadimi: standart — ha (eski API javobida maydon bo'lmasa ham). */
export type SupporterBadgesSaveResult = 'saved' | 'unchanged' | 'superseded' | 'skipped';

const withSupporterBadges = (user: UserMe, show: boolean): UserMe => ({
  ...user,
  preferences: {
    ...(user.preferences ?? {
      audioQuality: 'auto',
      privateSession: false,
      privateSessionExpiresAt: null,
      showSupporterBadges: true,
      personalizedRecommendations: true,
    }),
    showSupporterBadges: show,
  },
});

/** Nishon sozlamasini saqlash navbati (modul darajasida — store bitta). */
const badgeSave = { inFlight: null as Promise<unknown> | null, seq: 0, confirmed: true };

export function supporterBadgesShown(
  user: Pick<UserMe, 'preferences'> | null | undefined,
): boolean {
  return user?.preferences?.showSupporterBadges !== false;
}

/** Shaxsiy tavsiyalar yoqiqmi: standart — ha. */
export function personalRecsOn(user: Pick<UserMe, 'preferences'> | null | undefined): boolean {
  return user?.preferences?.personalizedRecommendations !== false;
}

export const authFlows = createAuthFlows({
  requestPhoneOtp: api.auth.requestPhoneOtp,
  verifyPhoneOtp: api.auth.verifyPhoneOtp,
  emailLogin: api.auth.emailLogin,
  setTokens: (t: LoginResponse) =>
    client.setTokens({
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresIn: t.expiresIn,
    }),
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

  setShowSupporterBadges(show) {
    const prev = get().user;
    if (!prev) return Promise.resolve('skipped');
    // Navbat bo'sh — joriy (server bilan sinxron) qiymat tasdiqlangan holat hisoblanadi.
    if (!badgeSave.inFlight) badgeSave.confirmed = supporterBadgesShown(prev);
    const seq = ++badgeSave.seq;
    set({ user: withSupporterBadges(prev, show) });
    const sameUser = () => get().user?.id === prev.id;
    const send = async (): Promise<SupporterBadgesSaveResult> => {
      if (seq !== badgeSave.seq || !sameUser()) return 'superseded';
      if (show === badgeSave.confirmed) return 'unchanged';
      try {
        const user = await api.me.update({ showSupporterBadges: show });
        badgeSave.confirmed = supporterBadgesShown(user);
        if (sameUser()) {
          // Javob kelguncha yangi bosish bo'lgan bo'lsa — server maydonlari olinadi, lekin optimistik tanlov saqlanadi.
          const current = supporterBadgesShown(get().user);
          set({ user: seq === badgeSave.seq ? user : withSupporterBadges(user, current) });
        }
        return seq === badgeSave.seq ? 'saved' : 'superseded';
      } catch (e) {
        // Faqat oxirgi tanlov xatosi foydalanuvchiga: tasdiqlangan qiymatga qaytamiz. Eskisi — keyingisi yuboriladi.
        if (seq !== badgeSave.seq) return 'superseded';
        const cur = get().user;
        if (cur && sameUser()) set({ user: withSupporterBadges(cur, badgeSave.confirmed) });
        throw e;
      }
    };
    // Bo'sh bo'lsa — darhol; aks holda parvozdagi so'rov tugagach (bir vaqtda faqat bitta PATCH).
    const prior = badgeSave.inFlight;
    const run = prior ? prior.then(send) : send();
    const tracked: Promise<unknown> = run
      .catch(() => undefined)
      .then(() => {
        if (badgeSave.inFlight === tracked) badgeSave.inFlight = null;
      });
    badgeSave.inFlight = tracked;
    return run;
  },

  async setPersonalizedRecommendations(on) {
    const id = get().user?.id;
    if (!id) return;
    const res = await api.me.update({ personalizedRecommendations: on });
    const cur = get().user;
    // Faqat shu maydon olinadi: parallel saqlanayotgan boshqa sozlama (nishonlar) bosib ketilmaydi.
    if (cur?.id === id && res.preferences)
      set({
        user: {
          ...cur,
          preferences: {
            ...(cur.preferences ?? res.preferences),
            personalizedRecommendations: personalRecsOn(res),
          },
        },
      });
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
