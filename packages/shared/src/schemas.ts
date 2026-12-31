import { z } from 'zod';
import { CONTENT_STATUSES, LOCALES, RELEASE_TYPES, ROLES } from './enums';
import { vmsg } from './contracts/validation-codes';

/** O'zbekiston telefon raqami: +998XXXXXXXXX */
export const uzPhoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+998\d{9}$/, vmsg('PHONE_INVALID')));

/** Xato `message` — kod (`OTP_CODE_INVALID`), klientlar `validationCodes.*` orqali tarjima qiladi. */
export const otpCodeSchema = z.string().regex(/^\d{6}$/, vmsg('OTP_CODE_INVALID'));

// ---------- Auth ----------
export const phoneOtpRequestSchema = z.object({
  phone: uzPhoneSchema,
  /** Cloudflare Turnstile tokeni — server `CAPTCHA_REQUIRED` qaytarganda yuboriladi. */
  captchaToken: z.string().max(4096).optional(),
});
export type PhoneOtpRequest = z.infer<typeof phoneOtpRequestSchema>;

export const phoneOtpVerifySchema = z.object({
  phone: uzPhoneSchema,
  code: otpCodeSchema,
  displayName: z.string().min(1).max(80).optional(),
});
export type PhoneOtpVerify = z.infer<typeof phoneOtpVerifySchema>;

export const emailRegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  displayName: z.string().min(1).max(80),
});
export type EmailRegister = z.infer<typeof emailRegisterSchema>;

export const emailLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type EmailLogin = z.infer<typeof emailLoginSchema>;

export const googleLoginSchema = z.object({ idToken: z.string().min(10) });
export type GoogleLogin = z.infer<typeof googleLoginSchema>;

/** Telegram Login Widget qaytaradigan ma'lumot (hash bilan imzolangan). */
export const telegramLoginSchema = z.object({
  id: z.number(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  photo_url: z.string().url().optional(),
  auth_date: z.number(),
  hash: z.string(),
});
export type TelegramLogin = z.infer<typeof telegramLoginSchema>;

export const refreshTokenSchema = z.object({ refreshToken: z.string().min(10) });

export const authTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().describe('access token amal qilish muddati, soniya'),
});
export type AuthTokens = z.infer<typeof authTokensSchema>;

// ---------- Users ----------
export const AUDIO_QUALITY_PREFERENCES = ['auto', 'low', 'normal', 'high', 'lossless'] as const;
/** Shaxsiy ijro sozlamalari (users.preferences JSON). */
export const userPreferencesSchema = z.object({
  /** Afzal ko'rilgan sifat (`auto` — tarmoqqa qarab). Server baribir tarif bo'yicha cheklaydi. */
  audioQuality: z.enum(AUDIO_QUALITY_PREFERENCES),
  /** Shaxsiy seans: yoqilganda tinglashlar tarixda ko'rinmaydi (royalti uchun hisoblanadi). 6 soatdan keyin o'chadi. */
  privateSession: z.boolean(),
  privateSessionExpiresAt: z.string().nullable(),
  /** Erta tinglash qo'llab-quvvatlovchi nishonlari ommaviy profilda ko'rinadimi (standart: ha). */
  showSupporterBadges: z.boolean(),
  /** Tinglash tarixi, layk va obunalar asosidagi shaxsiy tavsiyalar (standart: ha; server ham shuni qo'llaydi). */
  personalizedRecommendations: z.boolean().default(true),
});
export type UserPreferences = z.infer<typeof userPreferencesSchema>;

export const userMeSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  avatarUrl: z.string().url().nullable(),
  /** Ommaviy `@username` (`PUT /me/username`); o'rnatilmagan — null. */
  username: z.string().nullable().optional(),
  phone: z.string().nullable(),
  email: z.string().email().nullable(),
  locale: z.enum(LOCALES),
  roles: z.array(z.enum(ROLES)),
  hideExplicit: z.boolean(),
  createdAt: z.string(),
  /** Ijro sozlamalari (tinglovchi API qo'shgan; eski klientlar e'tiborsiz qoldiradi). */
  preferences: userPreferencesSchema.optional(),
  /** Premium huquqi bormi ("hamma bepul" rejimida ham true). */
  premium: z.boolean().optional(),
});
export type UserMe = z.infer<typeof userMeSchema>;

// ---------- Katalog (ommaviy ko'rinish) ----------
export const artistSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  avatarUrl: z.string().url().nullable(),
  verified: z.boolean(),
  /** AI artist ("AI" belgisi). */
  ai: z.boolean().optional(),
});
export type ArtistSummary = z.infer<typeof artistSummarySchema>;

export const albumSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  type: z.enum(RELEASE_TYPES),
  coverUrl: z.string().url().nullable(),
  releaseDate: z.string().nullable(),
  artists: z.array(artistSummarySchema),
});
export type AlbumSummary = z.infer<typeof albumSummarySchema>;

export const trackSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  durationSec: z.number().int(),
  explicit: z.boolean(),
  /** AI yaratgan: trekning o'z belgisi yoki artistlaridan biri AI. */
  ai: z.boolean().optional(),
  coverUrl: z.string().url().nullable(),
  artists: z.array(artistSummarySchema),
  album: albumSummarySchema.pick({ id: true, title: true }).nullable(),
  playCount: z.number().int(),
  liked: z.boolean().optional(),
});
export type TrackSummary = z.infer<typeof trackSummarySchema>;

export const contentStatusSchema = z.enum(CONTENT_STATUSES);

// ---------- Umumiy ----------
export const paginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const paginated = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** Barcha API xatolari shu ko'rinishda qaytadi. */
export const apiErrorSchema = z.object({
  statusCode: z.number(),
  code: z.string().describe("mashina o'qiydigan kod, masalan OTP_EXPIRED"),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
