/**
 * Klient muhit sozlamalari. Bu yerda faqat OMMAVIY qiymatlar bo'ladi: EXPO_PUBLIC_* o'zgaruvchilari
 * ilova bundle'iga ochiq holda tushadi, shuning uchun ularga hech qachon maxfiy kalit yozilmaydi.
 */
const rawApiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export const env = {
  apiUrl: rawApiUrl.replace(/\/+$/, ''),
  useMocks: (process.env.EXPO_PUBLIC_USE_MOCKS ?? 'true') !== 'false',
  /** Cloudflare Turnstile site key — ommaviy (maxfiy kalit faqat API serverda). */
  turnstileSiteKey: process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '',
  /** Google OAuth client ID'lari ham ommaviy identifikatorlar. */
  googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
  googleAndroidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '',
  telegramBotName: process.env.EXPO_PUBLIC_TELEGRAM_BOT_NAME ?? '',
  isDev: typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production',
} as const;

/** Produksiyada faqat HTTPS. Dev'da localhost/LAN uchun http ruxsat etiladi. */
export function assertSecureBaseUrl(url: string, isDev: boolean): void {
  if (!isDev && !url.startsWith('https://')) {
    throw new Error('API manzili produksiyada https:// bilan boshlanishi shart');
  }
}
