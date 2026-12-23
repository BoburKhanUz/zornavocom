/**
 * Umumiy validatsiya xato KODLARI (Zod `message` sifatida). Sxemalarga matn yozilmaydi — u faqat bitta tilda
 * bo'lib qoladi. API `VALIDATION_ERROR.details[].message` da shu kodni qaytaradi; klientlar uni
 * `validationCodes.<KOD>` kaliti orqali 4 tilda ko'rsatadi (matnlar: `i18n/validation-messages.ts`).
 *
 * Bu fayl hech narsani import qilmaydi (schemas.ts / api-schemas.ts dan aylanma importsiz foydalaniladi).
 */
export const VALIDATION_CODES = {
  /** Telefon raqam +998XXXXXXXXX ko'rinishida emas. */
  phoneInvalid: 'PHONE_INVALID',
  /** SMS/email bir martalik kodi 6 raqam emas. */
  otpCodeInvalid: 'OTP_CODE_INVALID',
  /** Authenticator (TOTP) kodi 6 raqam emas. */
  totpCodeInvalid: 'TOTP_CODE_INVALID',
  /** 2FA tasdiqlash: 6 raqamli TOTP yoki zaxira kod (xxxx-xxxx) ham emas. */
  mfaCodeInvalid: 'MFA_CODE_INVALID',
  /** Email havolasidagi token formati noto'g'ri. */
  emailTokenInvalid: 'EMAIL_TOKEN_INVALID',
  /** PATCH so'rovida birorta ham maydon yo'q. */
  atLeastOneField: 'AT_LEAST_ONE_FIELD',
  /** Foydalanuvchi nomi (username) qoidalari. */
  usernameTooShort: 'USERNAME_TOO_SHORT',
  usernameTooLong: 'USERNAME_TOO_LONG',
  usernameInvalidChars: 'USERNAME_INVALID_CHARS',
  usernameInvalidEdges: 'USERNAME_INVALID_EDGES',
  usernameConsecutiveSymbols: 'USERNAME_CONSECUTIVE_SYMBOLS',
  usernameDigitsOnly: 'USERNAME_DIGITS_ONLY',
} as const;

export type ValidationCode = (typeof VALIDATION_CODES)[keyof typeof VALIDATION_CODES];
export const VALIDATION_CODE_LIST = Object.values(VALIDATION_CODES) as ValidationCode[];

export function isValidationCodeValue(v: unknown): v is ValidationCode {
  return typeof v === 'string' && (VALIDATION_CODE_LIST as readonly string[]).includes(v);
}

/** Zod `message` uchun qisqa yordamchi: `z.string().min(3, vmsg('USERNAME_TOO_SHORT'))`. */
export const vmsg = (code: ValidationCode) => ({ message: code });

/**
 * API `VALIDATION_ERROR` javobi (`details[]`) yoki Zod `issues[]` dan birinchi tanish validatsiya kodi; yo'q — null.
 * Klientlar natijani `validationCodes.<KOD>` orqali tarjima qiladi.
 */
export function firstValidationCode(details: unknown): ValidationCode | null {
  if (!Array.isArray(details)) return null;
  for (const d of details as unknown[]) {
    const msg = d && typeof d === 'object' ? (d as { message?: unknown }).message : undefined;
    if (isValidationCodeValue(msg)) return msg;
  }
  return null;
}
