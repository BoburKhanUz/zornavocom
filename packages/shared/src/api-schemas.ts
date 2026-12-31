import { z } from 'zod';
import { httpUrlSchema } from './http-url';
import { AUTH_PROVIDERS, LOCALES } from './enums';
import { DEVICE_PLATFORMS, MEDIA_USAGES, MFA_FACTOR_TYPES } from './domain-enums';
import { bankDetailsSchema } from './studio';
import { vmsg } from './contracts/validation-codes';
import {
  AUDIO_QUALITY_PREFERENCES,
  albumSummarySchema,
  artistSummarySchema,
  authTokensSchema,
  emailLoginSchema,
  otpCodeSchema,
  telegramLoginSchema,
  trackSummarySchema,
  userMeSchema,
  uzPhoneSchema,
} from './schemas';

// ---------- Auth: javoblar ----------

/**
 * Kirish natijasi.
 * - `transport: 'bearer'` (mobil): tokenlar javob tanasida.
 * - `transport: 'cookie'` (web, `X-Auth-Transport: cookie` sarlavhasi bilan): tokenlar httpOnly cookie'da,
 *   `tokens` = null, `csrfToken` — keyingi POST/PATCH/DELETE so'rovlarda `X-CSRF-Token` sarlavhasiga qo'yiladi.
 * - `mfaRequired: true` — 2FA yoqilgan akkaunt (xodimlarda majburiy) — `/auth/mfa/verify` orqali TOTP yoki zaxira kod bilan
 *   tasdiqlash kerak; ungacha himoyalangan amallar `403 MFA_REQUIRED`.
 */
export const authResultSchema = z.object({
  user: userMeSchema,
  tokens: authTokensSchema.nullable(),
  transport: z.enum(['bearer', 'cookie']),
  csrfToken: z.string().optional(),
  mfaRequired: z.boolean(),
  isNewUser: z.boolean().optional(),
});
export type AuthResult = z.infer<typeof authResultSchema>;

export const otpRequestResultSchema = z.object({
  sent: z.literal(true),
  /** Qayta so'rash mumkin bo'lgan vaqtgacha soniya. */
  retryAfterSec: z.number().int(),
  expiresInSec: z.number().int(),
});
export type OtpRequestResult = z.infer<typeof otpRequestResultSchema>;

/** Web cookie rejimida body bo'sh bo'lishi mumkin (refresh token cookie'dan olinadi). */
export const refreshRequestSchema = z.object({ refreshToken: z.string().min(10).optional() });
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const sessionSchema = z.object({
  id: z.string().uuid(),
  deviceName: z.string().nullable(),
  platform: z.enum(DEVICE_PLATFORMS).nullable(),
  ip: z.string().nullable(),
  city: z.string().nullable(),
  countryCode: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionSchema>;

export const identitySchema = z.object({
  id: z.string().uuid(),
  provider: z.enum(AUTH_PROVIDERS),
  /** Maskalangan identifikator (telefon/email) yoki provayder nomi. */
  label: z.string(),
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
  /**
   * Usul tasdiqlanganmi (email — havola ochilguncha `false`, u bilan kirib bo'lmaydi). Eski klientlar uchun ixtiyoriy.
   */
  verified: z.boolean().optional(),
  /** Ko'rsatish uchun qiymat (lokalizatsiyasiz): maskalangan telefon/email, Google emaili, Telegram `@username`. */
  detail: z.string().nullable().optional(),
  /** Apple: foydalanuvchi "Hide My Email" (private relay) manzilini tanlagan. */
  privateRelay: z.boolean().optional(),
});
export type IdentityInfo = z.infer<typeof identitySchema>;

export const linkPhoneVerifySchema = z.object({ phone: uzPhoneSchema, code: otpCodeSchema });
export const linkEmailSchema = emailLoginSchema.extend({ password: z.string().min(8).max(128) });
export type LinkEmail = z.infer<typeof linkEmailSchema>;
export type LinkPhoneVerify = z.infer<typeof linkPhoneVerifySchema>;

// ---------- 2FA va qayta tasdiqlash ----------
export const totpSetupResultSchema = z.object({
  factorId: z.string().uuid(),
  secret: z.string(),
  otpauthUrl: z.string(),
});
export type TotpSetupResult = z.infer<typeof totpSetupResultSchema>;

export const totpCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, vmsg('TOTP_CODE_INVALID')),
});

/**
 * 2FA kodi: 6 xonali TOTP yoki zaxira kod (xxxx-xxxx; registr, bo'shliq va chiziqchalar e'tiborsiz).
 * Xato `message` — `MFA_CODE_INVALID` (4 tilda tarjima klientda).
 */
export const MFA_CODE_RE = /^\s*(\d{3}\s?\d{3}|[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4})\s*$/;
export const mfaCodeField = z
  .string()
  .min(6, vmsg('MFA_CODE_INVALID'))
  .max(20, vmsg('MFA_CODE_INVALID'))
  .regex(MFA_CODE_RE, vmsg('MFA_CODE_INVALID'));

/** 2FA tasdiqlash: 6 xonali TOTP yoki zaxira kod (xxxx-xxxx). */
export const mfaVerifySchema = z.object({ code: mfaCodeField });

export const recoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });

/**
 * `POST /auth/step-up` — sessiyani qayta tasdiqlash (token qaytmaydi, server sessiyada `reauthenticatedAt` belgilaydi).
 * 2FA yoqilgan akkauntda faqat `totp` (aks holda `403 STEP_UP_REQUIRES_TOTP`); `code` — 6 xonali TOTP yoki
 * bir martalik zaxira kod (login 2FA bilan bir xil: audit, xabar, umumiy urinishlar limiti).
 * `sms` — `POST /auth/step-up/sms` yuborgan 6 xonali kod (`step_up` maqsadli OTP).
 */
export const stepUpSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('password'), password: z.string().min(1) }),
  z.object({ method: z.literal('totp'), code: mfaCodeField }),
  z.object({ method: z.literal('sms'), code: otpCodeSchema }),
  /** Faqat ijtimoiy usul bilan kirgan foydalanuvchi: allaqachon BOG'LANGAN provayder orqali qayta kirish. */
  z.object({ method: z.literal('google'), idToken: z.string().min(10).max(8192) }),
  z.object({
    method: z.literal('apple'),
    identityToken: z.string().min(20).max(8192),
    nonce: z.string().min(8).max(256).optional(),
  }),
  z.object({ method: z.literal('telegram'), data: telegramLoginSchema }),
]);
export type StepUpRequest = z.infer<typeof stepUpSchema>;

export const mfaFactorTypeSchema = z.enum(MFA_FACTOR_TYPES);

// ---------- Foydalanuvchi ----------
export const updateMeSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    locale: z.enum(LOCALES),
    hideExplicit: z.boolean(),
    /** Afzal audio sifati (`auto` | low | normal | high | lossless). */
    audioQuality: z.enum(AUDIO_QUALITY_PREFERENCES),
    /** Shaxsiy seansni yoqish/o'chirish. */
    privateSession: z.boolean(),
    /** Qo'llab-quvvatlovchi nishonlarini ommaviy profilda ko'rsatish (false — yashirish). */
    showSupporterBadges: z.boolean(),
    /** Shaxsiy tavsiyalar (false — tarix, layk va obunalar tavsiya tanlashda ishlatilmaydi). */
    personalizedRecommendations: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, vmsg('AT_LEAST_ONE_FIELD'));
export type UpdateMe = z.infer<typeof updateMeSchema>;

// ---------- Katalog: batafsil ----------
export const artistDetailSchema = artistSummarySchema.extend({
  bio: z.string().nullable(),
  bannerUrl: z.string().url().nullable(),
  followerCount: z.number().int(),
  monthlyListeners: z.number().int(),
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
});
export type ArtistDetail = z.infer<typeof artistDetailSchema>;

export const albumDetailSchema = albumSummarySchema.extend({
  description: z.string().nullable(),
  trackCount: z.number().int(),
  durationSec: z.number().int(),
  tracks: z.array(trackSummarySchema),
});
export type AlbumDetail = z.infer<typeof albumDetailSchema>;

export const trackDetailSchema = trackSummarySchema.extend({
  language: z.string().nullable(),
  genre: z.object({ id: z.string().uuid(), slug: z.string(), name: z.string() }).nullable(),
  releaseDate: z.string().nullable(),
  hasLyrics: z.boolean(),
  credits: z.array(
    z.object({ role: z.string(), name: z.string(), artistId: z.string().uuid().nullable() }),
  ),
});
export type TrackDetail = z.infer<typeof trackDetailSchema>;

export const homeSectionSchema = z.object({
  key: z.string(),
  type: z.enum(['tracks', 'albums', 'artists']),
  title: z.string(),
  items: z.array(z.union([trackSummarySchema, albumSummarySchema, artistSummarySchema])),
});
export const homeResponseSchema = z.object({ sections: z.array(homeSectionSchema) });
export type HomeResponse = z.infer<typeof homeResponseSchema>;

// ---------- Media ----------
export const uploadRequestSchema = z.object({
  usage: z.enum(MEDIA_USAGES),
  contentType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive(),
  filename: z.string().min(1).max(255).optional(),
});
export type UploadRequest = z.infer<typeof uploadRequestSchema>;

export const uploadTicketSchema = z.object({
  assetId: z.string().uuid(),
  uploadUrl: z.string().url(),
  method: z.literal('PUT'),
  /** Yuklashda aynan shu sarlavhalar yuborilishi shart (imzoga kiritilgan). */
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});
export type UploadTicket = z.infer<typeof uploadTicketSchema>;

export const streamUrlSchema = z.object({
  url: z.string().url(),
  quality: z.string(),
  expiresAt: z.string(),
});
export type StreamUrl = z.infer<typeof streamUrlSchema>;

// ---------- Hamkorlik arizasi (artist.zornavo.com / leybl.zornavo.com) ----------

/** Ochiq qism (partner_applications.summary): moderator ro'yxati uchun, shaxsiy ma'lumotsiz. */
export const partnerApplicationSummarySchema = z.object({
  displayName: z.string().trim().min(1).max(200),
  genres: z.array(z.string().max(64)).max(10).default([]),
  links: z
    .array(httpUrlSchema.pipe(z.string().max(500)))
    .max(10)
    .default([]),
  city: z.string().max(100).optional(),
});
export type PartnerApplicationSummary = z.infer<typeof partnerApplicationSummarySchema>;

const pinflSchema = z.string().regex(/^\d{14}$/, 'PINFL 14 raqam');
const stirSchema = z.string().regex(/^\d{9}$/, 'STIR 9 raqam');

/**
 * Shaxsiy qism — faqat shifrlangan holda saqlanadi (partner_applications.payload_enc, AAD = ariza id).
 * Ochiq ustunlarga, auditga yoki logga tushmaydi.
 */
export const partnerApplicationPayloadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('artist'),
    fullName: z.string().trim().min(3).max(200),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    phone: uzPhoneSchema,
    email: z.string().email().max(254).optional(),
    pinfl: pinflSchema.optional(),
    passportSeries: z
      .string()
      .regex(/^[A-Z]{2}\d{7}$/)
      .optional(),
    address: z.string().max(500).optional(),
    /** To'lov rekvizitlari (ariza tasdiqlangach payout_accounts'ga ko'chiriladi). */
    bank: bankDetailsSchema.optional(),
  }),
  z.object({
    kind: z.literal('label'),
    legalName: z.string().trim().min(2).max(255),
    stir: stirSchema,
    directorFullName: z.string().trim().min(3).max(200),
    phone: uzPhoneSchema,
    email: z.string().email().max(254),
    legalAddress: z.string().max(500),
    bankAccount: z
      .string()
      .regex(/^\d{20}$/)
      .optional(),
    bankMfo: z
      .string()
      .regex(/^\d{5}$/)
      .optional(),
  }),
]);
export type PartnerApplicationPayload = z.infer<typeof partnerApplicationPayloadSchema>;
