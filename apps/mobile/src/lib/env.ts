/**
 * Klient muhit sozlamalari. Bu yerda faqat OMMAVIY qiymatlar bo'ladi: EXPO_PUBLIC_* o'zgaruvchilari
 * ilova bundle'iga ochiq holda tushadi, shuning uchun ularga hech qachon maxfiy kalit yozilmaydi.
 */
import Constants from 'expo-constants';

const rawApiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export class MockModeRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MockModeRefusedError';
  }
}

/**
 * Mock rejim (ichki mock server, soxta OTP) faqat aniq yoqilganda: EXPO_PUBLIC_USE_MOCKS=true.
 * Standart — o'chiq. `production` profili (APP_ENV=production) mock'ni hech qachon qabul qilmaydi:
 * app.config.ts build'ni to'xtatadi, bu yerda esa ilova ishga tushishda xato beradi (fail closed).
 */
export function resolveMobileUseMocks(
  raw: string | undefined,
  appEnv: string | undefined,
): boolean {
  if ((raw ?? '').trim().toLowerCase() !== 'true') return false;
  if (appEnv === 'production') {
    throw new MockModeRefusedError('EXPO_PUBLIC_USE_MOCKS=true production profilida rad etildi');
  }
  return true;
}

const appEnv = (Constants.expoConfig?.extra as { appEnv?: string } | undefined)?.appEnv;

export const env = {
  apiUrl: rawApiUrl.replace(/\/+$/, ''),
  /** Ommaviy veb-sayt (huquqiy hujjatlar sahifalari: /terms, /privacy ...). */
  webUrl: (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://zornavo.com').replace(/\/+$/, ''),
  appEnv: appEnv ?? 'development',
  useMocks: resolveMobileUseMocks(process.env.EXPO_PUBLIC_USE_MOCKS, appEnv),
  /** Cloudflare Turnstile site key — ommaviy (maxfiy kalit faqat API serverda). */
  turnstileSiteKey: process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '',
  /** Google OAuth client ID'lari ham ommaviy identifikatorlar. */
  googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
  googleAndroidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '',
  telegramBotName: process.env.EXPO_PUBLIC_TELEGRAM_BOT_NAME ?? '',
  /** Telegram OAuth (oauth.telegram.org) uchun bot ID — tokenning ':' dan oldingi raqam qismi, ommaviy. */
  telegramBotId: (process.env.EXPO_PUBLIC_TELEGRAM_BOT_ID ?? '').replace(/\D/g, ''),
  /** Google web client ID (ID token `aud` uchun; API GOOGLE_CLIENT_IDS ga ham qo'shiladi). */
  googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
  /** Yangilash ekrani do'kon havolalari (ommaviy). */
  iosStoreUrl: process.env.EXPO_PUBLIC_IOS_STORE_URL ?? '',
  androidStoreUrl: process.env.EXPO_PUBLIC_ANDROID_STORE_URL ?? '',
  isDev: typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production',
} as const;

/** Produksiyada faqat HTTPS. Dev'da localhost/LAN uchun http ruxsat etiladi. */
export function assertSecureBaseUrl(url: string, isDev: boolean): void {
  if (!isDev && !url.startsWith('https://')) {
    throw new Error('API manzili produksiyada https:// bilan boshlanishi shart');
  }
}
