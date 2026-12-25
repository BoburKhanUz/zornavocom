import {
  LOCALES,
  type ClientPushTokenRegister,
  type DevicePlatform,
  type Locale,
} from '@zornavo/shared';

/**
 * Push token ro'yxatdan o'tkazish (`POST /me/push-tokens`). Ruxsat so'rash va tokenni olish platformaga bog'liq
 * (`lib/push`), bu yerda faqat mantiq: token o'zgarmagan bo'lsa qayta yuborilmaydi, chiqishda o'chiriladi.
 */
export interface PushDeps {
  /** Ruxsat berilgan bo'lsa native token (FCM/APNs) yoki Expo push token; aks holda null. */
  getToken(): Promise<{ token: string; provider: ClientPushTokenRegister['provider'] } | null>;
  /** Ma'lumot uchun (API platformani sessiyadan aniqlaydi). */
  platform: DevicePlatform;
  locale(): string;
  register(body: ClientPushTokenRegister): Promise<unknown>;
  unregister(token: string): Promise<unknown>;
  /** Oxirgi yuborilgan token (qurilmada saqlanadi). */
  lastSent: { get(): Promise<string | null>; set(token: string | null): Promise<void> };
}

export function createPushRegistration(deps: PushDeps) {
  return {
    /** Kirgandan keyin chaqiriladi. Natija: 'registered' | 'unchanged' | 'denied'. */
    async sync(): Promise<'registered' | 'unchanged' | 'denied'> {
      const t = await deps.getToken();
      if (!t) return 'denied';
      if ((await deps.lastSent.get()) === t.token) return 'unchanged';
      const locale = deps.locale();
      await deps.register({
        token: t.token,
        provider: t.provider,
        ...((LOCALES as readonly string[]).includes(locale) ? { locale: locale as Locale } : {}),
      });
      await deps.lastSent.set(t.token);
      return 'registered';
    },
    /** Chiqishdan OLDIN (token hali amal qilganda) — xato bo'lsa ham chiqish davom etadi. */
    async unregister() {
      const last = await deps.lastSent.get();
      if (!last) return;
      await deps.unregister(last).catch(() => undefined);
      await deps.lastSent.set(null);
    },
  };
}
