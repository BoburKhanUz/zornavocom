import { telegramLoginSchema, type TelegramLogin } from '@zornavo/shared';

/** Telegram OAuth (mobil): oauth.telegram.org → zornavo.com/auth/telegram/mobile → zornavo://auth/telegram#tgAuthResult=… */
export const TELEGRAM_RETURN_URL = 'zornavo://auth/telegram';
export const TELEGRAM_WEB_ORIGIN = 'https://zornavo.com';

export function telegramAuthUrl(botId: string, origin = TELEGRAM_WEB_ORIGIN): string {
  const q = new URLSearchParams({
    bot_id: botId,
    origin,
    return_to: `${origin}/auth/telegram/mobile`,
    request_access: 'write',
    embed: '0',
  });
  return `https://oauth.telegram.org/auth?${q.toString()}`;
}

function decodeBase64(input: string): string {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

/**
 * Qaytgan URL'dan Telegram ma'lumotini ajratadi. Imzo (hash) faqat API'da tekshiriladi — bu yerda faqat shakl.
 * Noto'g'ri yoki yo'q bo'lsa null.
 */
export function parseTelegramResult(url: string): TelegramLogin | null {
  const m = /[#&?]tgAuthResult=([^&#]+)/.exec(url);
  if (!m?.[1]) return null;
  try {
    const raw = JSON.parse(decodeBase64(decodeURIComponent(m[1]))) as unknown;
    const parsed = telegramLoginSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Apple nonce: ilovada tasodifiy satr, Apple'ga sha256 hex yuboriladi, API'ga xom holda (API ikkalasini taqqoslaydi). */
export function randomNonce(random: (n: number) => Uint8Array, bytes = 16): string {
  return Array.from(random(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface GoogleClientIds {
  googleIosClientId: string;
  googleAndroidClientId: string;
  googleWebClientId: string;
}
/** Placeholder: expo-auth-session hook har doim chaqiriladi (hook qoidasi), lekin bo'sh ID bilan web'da yiqiladi. */
export const GOOGLE_UNSET_CLIENT_ID = 'unset';

/**
 * Joriy platforma uchun Google client ID (bo'sh — sozlanmagan: tugma yashiriladi). `hookConfig` — hook'ka beriladigan
 * qiymatlar: bo'sh ID o'rniga placeholder (aks holda web'da "webClientId must be defined" bilan yiqiladi).
 */
export function googleSignInConfig(platform: string, ids: GoogleClientIds) {
  const current =
    platform === 'ios'
      ? ids.googleIosClientId
      : platform === 'android'
        ? ids.googleAndroidClientId
        : ids.googleWebClientId;
  return {
    configured: Boolean(current.trim()),
    hookConfig: {
      iosClientId: ids.googleIosClientId || GOOGLE_UNSET_CLIENT_ID,
      androidClientId: ids.googleAndroidClientId || GOOGLE_UNSET_CLIENT_ID,
      webClientId: ids.googleWebClientId || GOOGLE_UNSET_CLIENT_ID,
    },
  };
}
