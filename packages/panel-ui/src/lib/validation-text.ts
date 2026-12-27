import { isBankDetailsErrorCode, isValidationCodeValue } from '@zornavo/shared';
import { ApiRequestError } from './api';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * `@zornavo/shared` sxemalaridagi validatsiya xato kodi (Zod `message`) — `validationCodes.<KOD>` kaliti mavjud:
 * bank rekvizitlari (panel common lug'ati) va umumiy kodlar (OTP/TOTP/2FA/telefon/username — VALIDATION_MESSAGES,
 * ilovalar `dictionaries.ts` da qo'shadi).
 */
export function isValidationCode(message: unknown): message is string {
  return isBankDetailsErrorCode(message) || isValidationCodeValue(message);
}

/**
 * Forma xatosi matni: Zod `message` shared xato kodi bo'lsa — tarjimasi (`validationCodes.*`), aks holda `fallback`
 * (Zod'ning inglizcha standart matni foydalanuvchiga chiqmasin). Xato bo'lmasa — undefined.
 */
export function validationText(
  t: (k: never, vars?: never) => string,
  message: string | undefined,
  fallback?: string,
): string | undefined {
  if (message === undefined) return undefined;
  const tt = t as unknown as Translate;
  if (isValidationCode(message)) return tt(`validationCodes.${message}`);
  return fallback ?? tt('validation.invalid');
}

/** API `VALIDATION_ERROR` javobidagi birinchi tanish xato kodi tarjimasi (`details[].message`), yo'q bo'lsa — null. */
export function apiValidationText(
  t: (k: never, vars?: never) => string,
  e: unknown,
): string | null {
  if (!(e instanceof ApiRequestError) || e.code !== 'VALIDATION_ERROR' || !Array.isArray(e.details))
    return null;
  for (const d of e.details as unknown[]) {
    const msg = d && typeof d === 'object' ? (d as { message?: unknown }).message : undefined;
    if (isValidationCode(msg)) return (t as unknown as Translate)(`validationCodes.${msg}`);
  }
  return null;
}

/**
 * Har qanday API xatosining foydalanuvchi matni (panel umumiy komponentlari uchun): validatsiya kodi →
 * `apiErrors.<KOD>` (ikkala panel lug'atida @zornavo/shared API_ERROR_MESSAGES) → `common.error`.
 */
export function apiErrorText(t: (k: never, vars?: never) => string, e: unknown): string {
  const tt = t as unknown as Translate;
  const validation = apiValidationText(t, e);
  if (validation) return validation;
  if (e instanceof ApiRequestError && e.code) {
    const key = `apiErrors.${e.code}`;
    const msg = tt(key);
    if (msg && msg !== key) return msg;
  }
  return tt('common.error');
}
