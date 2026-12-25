/**
 * Auth kelishuvi (W8): email tasdiqlash, parolni tiklash, email almashtirish, Apple, sessiyalar,
 * pochta navbati (API → worker) va klientlar tekshiradigan xato kodlari.
 */
import { z } from 'zod';
import { LOCALES } from '../enums';
import { vmsg } from './validation-codes';

const emailField = z.string().trim().toLowerCase().email().max(254);
const passwordField = z.string().min(8).max(128);
/** Email havolasidagi bir martalik token (base64url, 43 belgi). */
const emailTokenField = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, vmsg('EMAIL_TOKEN_INVALID'));
const captchaField = z.string().max(4096).optional();

/** Enumeration'ga qarshi bir xil javob (email mavjudmi-yo'qmi oshkor qilinmaydi). */
export const acceptedResultSchema = z.object({ status: z.literal('accepted') });
export type AcceptedResult = z.infer<typeof acceptedResultSchema>;

// ---------- Email tasdiqlash ----------

/** `POST /auth/email/verify` — havoladagi token. */
export const emailVerifySchema = z.object({ token: emailTokenField });
export type EmailVerify = z.infer<typeof emailVerifySchema>;
export const emailVerifyResultSchema = z.object({
  status: z.literal('verified'),
  email: z.string().email(),
});
export type EmailVerifyResult = z.infer<typeof emailVerifyResultSchema>;

/** `POST /auth/email/verify/resend` — javob doim `202 {status:'accepted'}`. */
export const emailResendSchema = z.object({ email: emailField, captchaToken: captchaField });
export type EmailResend = z.infer<typeof emailResendSchema>;

// ---------- Parol ----------

/** `POST /auth/password/forgot` — javob doim `202 {status:'accepted'}`. */
export const passwordForgotSchema = z.object({ email: emailField, captchaToken: captchaField });
export type PasswordForgot = z.infer<typeof passwordForgotSchema>;

/** `POST /auth/password/reset` — token bir martalik (30 daqiqa); barcha sessiyalar bekor qilinadi. */
export const passwordResetSchema = z.object({ token: emailTokenField, password: passwordField });
export type PasswordReset = z.infer<typeof passwordResetSchema>;

/** `POST /auth/password/change` (kirgan foydalanuvchi): joriy sessiyadan boshqa barcha sessiyalar bekor qilinadi. */
export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordField,
});
export type PasswordChange = z.infer<typeof passwordChangeSchema>;

// ---------- Email almashtirish ----------

/** `POST /auth/email/change` (step-up talab qilinadi) — yangi manzilga tasdiqlash havolasi yuboriladi. */
export const emailChangeSchema = z.object({ newEmail: emailField });
export type EmailChange = z.infer<typeof emailChangeSchema>;
/** `POST /auth/email/change/confirm` — yangi manzildagi havola tokeni. */
export const emailChangeConfirmSchema = emailVerifySchema;

// ---------- Apple ----------

/**
 * `POST /auth/apple` va `POST /auth/link/apple`. `identityToken` — Apple qaytargan JWT.
 * `nonce` — klient yaratgan xom nonce (iOS'da Apple'ga sha256(nonce) beriladi; server ikkala ko'rinishni qabul qiladi).
 * `fullName` — Apple ismni faqat birinchi kirishda beradi.
 */
export const appleLoginSchema = z.object({
  identityToken: z.string().min(20).max(8192),
  nonce: z.string().min(8).max(256).optional(),
  fullName: z
    .object({ givenName: z.string().max(80).nullish(), familyName: z.string().max(80).nullish() })
    .optional(),
});
export type AppleLogin = z.infer<typeof appleLoginSchema>;

// ---------- Sessiyalar ----------

export const revokeSessionsResultSchema = z.object({ revoked: z.number().int().min(0) });
export type RevokeSessionsResult = z.infer<typeof revokeSessionsResultSchema>;

// ---------- Xato kodlari (klientlar shular bo'yicha yo'naltiradi) ----------

export const AUTH_ERROR_CODES = {
  invalidCredentials: 'INVALID_CREDENTIALS',
  /** Email+parol to'g'ri, lekin email tasdiqlanmagan — klient "emailni tekshiring" + qayta yuborish tugmasi. */
  emailNotVerified: 'EMAIL_NOT_VERIFIED',
  /** Email havolasi tokeni noto'g'ri, eskirgan yoki ishlatilgan. */
  invalidEmailToken: 'INVALID_EMAIL_TOKEN',
  /**
   * Google/Apple tasdiqlagan email boshqa (mavjud) akkauntga tegishli: avtomatik bog'lanmaydi —
   * klient "mavjud usul bilan kiring va Sozlamalar → Kirish usullari'da bog'lang" deb ko'rsatadi.
   * `details.methods` — mavjud akkauntning kirish usullari.
   */
  accountExists: 'ACCOUNT_EXISTS',
  emailInUse: 'EMAIL_IN_USE',
  /** `/auth/mfa/verify`: foydalanuvchida tasdiqlangan 2FA omili yo'q — klient omil qo'shish ekraniga yo'naltiradi. */
  mfaNotEnrolled: 'MFA_NOT_ENROLLED',
  mfaInvalidCode: 'MFA_INVALID_CODE',
  stepUpRequired: 'STEP_UP_REQUIRED',
  invalidAppleToken: 'INVALID_APPLE_TOKEN',
  appleNotConfigured: 'APPLE_NOT_CONFIGURED',
  invalidGoogleToken: 'INVALID_GOOGLE_TOKEN',
  googleNotConfigured: 'GOOGLE_NOT_CONFIGURED',
  telegramNotConfigured: 'TELEGRAM_NOT_CONFIGURED',
  noPassword: 'NO_PASSWORD',
} as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

// ---------- Pochta navbati (API → worker) ----------

/** BullMQ navbati nomi. API faqat qo'yadi; worker SMTP orqali yuboradi. Job nomi = shablon. */
export const MAIL_QUEUE = 'mail';
export const MAIL_TEMPLATES = [
  'email_verify',
  'password_reset',
  'email_change_verify',
  'email_changed_notice',
  'password_changed_notice',
] as const;
export type MailTemplate = (typeof MAIL_TEMPLATES)[number];

/**
 * Navbatdagi xat. Matn worker'da i18n shablon orqali yig'iladi (`mail.<template>.subject|body`).
 * `params.link` — bir martalik havola (maxfiy: logga yozilmaydi, job tugagach o'chiriladi).
 */
export const mailJobSchema = z.object({
  to: z.string().email(),
  template: z.enum(MAIL_TEMPLATES),
  locale: z.enum(LOCALES),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
});
export type MailJob = z.infer<typeof mailJobSchema>;
