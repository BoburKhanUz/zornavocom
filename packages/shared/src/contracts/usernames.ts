/**
 * Foydalanuvchi nomi (username, `@handle`): tinglovchining ommaviy profil manzili (`zornavo.com/u/<nom>`).
 *
 * - Registrga sezgir emas: saqlashda kichik harfga o'tkaziladi (DB: `lower(username)` unikal indeksi).
 * - Qoidalar (struktura — kodda, bitta joyda): 3–30 belgi, `a-z 0-9 . _`, harf/raqam bilan boshlanib tugaydi,
 *   `.`/`_` ketma-ket emas, faqat raqamlardan iborat emas. Xato — validatsiya KODI (`validationCodes.*`, 4 til).
 * - Band nomlar: shu ro'yxat + `settings.username_reserved_extra`; so'kinish so'zlari — `settings.username_blocked_words`.
 * - O'zgartirish oralig'i (`username_change_cooldown_days`) va eski nomning yo'naltirish oynasi
 *   (`username_release_days`) — `settings` jadvalidan (API).
 */
import { z } from 'zod';
import { publicUserProfileSchema } from './social-graph';
import type { ValidationCode } from './validation-codes';

const e = encodeURIComponent;

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;

/** Har doim band (tizim yo'llari, rollar, brend). Qo'shimchalari — `settings.username_reserved_extra`. */
export const RESERVED_USERNAMES = [
  'about',
  'abuse',
  'account',
  'accounts',
  'admin',
  'administrator',
  'ads',
  'advertising',
  'album',
  'albums',
  'api',
  'app',
  'apps',
  'artist',
  'artists',
  'assets',
  'auth',
  'billing',
  'blog',
  'cdn',
  'charts',
  'collection',
  'community',
  'contact',
  'copyright',
  'discover',
  'dmca',
  'docs',
  'download',
  'editor',
  'explore',
  'genre',
  'genres',
  'guest',
  'help',
  'home',
  'info',
  'label',
  'labels',
  'legal',
  'leybl',
  'library',
  'login',
  'logout',
  'mail',
  'me',
  'media',
  'moderator',
  'mood',
  'moods',
  'news',
  'notifications',
  'null',
  'official',
  'owner',
  'partner',
  'partners',
  'pay',
  'payment',
  'payments',
  'playlist',
  'playlists',
  'postmaster',
  'premium',
  'privacy',
  'profile',
  'radio',
  'register',
  'report',
  'root',
  'search',
  'security',
  'settings',
  'signin',
  'signup',
  'staff',
  'static',
  'status',
  'studio',
  'superuser',
  'support',
  'sysadmin',
  'system',
  'team',
  'terms',
  'test',
  'track',
  'tracks',
  'undefined',
  'user',
  'users',
  'video',
  'videos',
  'webmaster',
  'www',
  'zornavo',
] as const;

/** Shu bo'lakni o'z ichiga olgan nomlar ham band (rasmiy akkauntga o'xshatishga qarshi). */
export const RESERVED_USERNAME_FRAGMENTS = ['zornavo'] as const;
/** Shu so'zlar bilan boshlanadigan nomlar band (`admin_uz`, `support.team`). */
export const RESERVED_USERNAME_PREFIXES = [
  'admin',
  'support',
  'moderator',
  'official',
  'staff',
] as const;

/** Kiritilgan qiymatni solishtirish shakliga keltiradi: bo'shliqlar, boshidagi `@`, kichik harf. */
export function normalizeUsername(v: string): string {
  return v.trim().replace(/^@+/, '').toLowerCase();
}

/** Struktura qoidalari bo'yicha birinchi xato kodi (normallashtirilgan qiymat uchun); to'g'ri bo'lsa — null. */
export function usernameIssue(v: string): ValidationCode | null {
  if (v.length < USERNAME_MIN_LENGTH) return 'USERNAME_TOO_SHORT';
  if (v.length > USERNAME_MAX_LENGTH) return 'USERNAME_TOO_LONG';
  if (!/^[a-z0-9._]+$/.test(v)) return 'USERNAME_INVALID_CHARS';
  if (!/^[a-z0-9].*[a-z0-9]$/.test(v)) return 'USERNAME_INVALID_EDGES';
  if (/[._]{2}/.test(v)) return 'USERNAME_CONSECUTIVE_SYMBOLS';
  if (/^\d+$/.test(v)) return 'USERNAME_DIGITS_ONLY';
  return null;
}

/** Band nommi (shared ro'yxat, bo'laklar va sozlamadagi qo'shimchalar). Qiymat normallashtirilgan bo'lsin. */
export function isReservedUsername(v: string, extra: readonly string[] = []): boolean {
  const compact = v.replace(/[._]/g, '');
  if (
    (RESERVED_USERNAMES as readonly string[]).includes(v) ||
    (RESERVED_USERNAMES as readonly string[]).includes(compact)
  )
    return true;
  if (RESERVED_USERNAME_FRAGMENTS.some((f) => compact.includes(f))) return true;
  if (RESERVED_USERNAME_PREFIXES.some((p) => compact.startsWith(p))) return true;
  return extra.some((x) => {
    const n = normalizeUsername(x).replace(/[._]/g, '');
    return n.length > 0 && n === compact;
  });
}

/** So'kinish/taqiqlangan bo'lak (`settings.username_blocked_words`, bo'lak bo'yicha, `.`/`_` e'tiborsiz). */
export function containsBlockedWord(v: string, blocked: readonly string[]): boolean {
  const compact = v.replace(/[._]/g, '');
  return blocked.some((w) => {
    const n = w
      .trim()
      .toLowerCase()
      .replace(/[._\s]/g, '');
    return n.length > 0 && compact.includes(n);
  });
}

/** Kiritish maydoni: normallashtiradi va struktura qoidalarini tekshiradi (xato — kod). */
export const usernameSchema = z
  .string()
  .max(64, { message: 'USERNAME_TOO_LONG' })
  .transform(normalizeUsername)
  .superRefine((v, ctx) => {
    const code = usernameIssue(v);
    if (code) ctx.addIssue({ code: z.ZodIssueCode.custom, message: code });
  });

/** `PUT /me/username` */
export const setUsernameSchema = z.object({ username: usernameSchema });
export type SetUsername = z.infer<typeof setUsernameSchema>;

/** `GET /me/username/availability?username=` — format bu yerda tekshirilmaydi (javobda sabab qaytadi). */
export const usernameAvailabilityQuerySchema = z.object({ username: z.string().max(64) });
export type UsernameAvailabilityQuery = z.infer<typeof usernameAvailabilityQuerySchema>;

/**
 * Band emaslik sabablari: `invalid` — qoidalarga mos emas (`validationCode`), `reserved` — tizim/taqiqlangan nom,
 * `taken` — boshqa foydalanuvchida (yoki eski nom yo'naltirish oynasida), `current` — o'zingizning joriy nomingiz.
 */
export const USERNAME_UNAVAILABLE_REASONS = ['invalid', 'reserved', 'taken', 'current'] as const;
export type UsernameUnavailableReason = (typeof USERNAME_UNAVAILABLE_REASONS)[number];

export const usernameAvailabilitySchema = z.object({
  /** Normallashtirilgan nom. */
  username: z.string(),
  available: z.boolean(),
  reason: z.enum(USERNAME_UNAVAILABLE_REASONS).nullable(),
  /** `reason = invalid` bo'lsa — validatsiya kodi (`USERNAME_TOO_SHORT` va h.k.). */
  validationCode: z.string().nullable(),
});
export type UsernameAvailability = z.infer<typeof usernameAvailabilitySchema>;

/** `GET /me/username`, `PUT /me/username` javobi. */
export const usernameStatusSchema = z.object({
  username: z.string().nullable(),
  /** Oxirgi o'zgartirish vaqti (birinchi marta o'rnatish ham). */
  changedAt: z.string().nullable(),
  /** Keyingi o'zgartirish mumkin bo'lgan vaqt; hozir mumkin bo'lsa — null. */
  nextChangeAt: z.string().nullable(),
  /** `username_change_cooldown_days` (0 — cheklovsiz). */
  cooldownDays: z.number().int().nonnegative(),
  /** Eski nom shuncha kun yangi profilga yo'naltiriladi (`username_release_days`). */
  releaseDays: z.number().int().nonnegative(),
});
export type UsernameStatus = z.infer<typeof usernameStatusSchema>;

/**
 * `GET /users/by-username/:username` — ommaviy profil. Eski nom (yo'naltirish oynasida) bo'yicha so'ralsa,
 * `username` — JORIY nom: klient manzilni `/u/<joriy>` ga almashtiradi.
 */
export const usernameProfileSchema = publicUserProfileSchema.extend({
  /** So'ralgan nom eski nom edi (yo'naltirildi). */
  redirected: z.boolean(),
});
export type UsernameProfile = z.infer<typeof usernameProfileSchema>;

/** Username API xato kodlari (matnlari — `i18n/api-errors.ts`). */
export const USERNAME_ERROR_CODES = {
  taken: 'USERNAME_TAKEN',
  reserved: 'USERNAME_RESERVED',
  cooldown: 'USERNAME_CHANGE_COOLDOWN',
  rateLimited: 'USERNAME_RATE_LIMITED',
} as const;

export const USERNAME_ENDPOINTS = {
  status: '/me/username',
  set: '/me/username',
  availability: (username: string) => `/me/username/availability?username=${e(username)}`,
  profile: (username: string) => `/users/by-username/${e(normalizeUsername(username))}`,
} as const;

/** Ommaviy profil yo'li (web va mobil deeplink). */
export const usernamePath = (username: string) => `/u/${e(normalizeUsername(username))}`;
