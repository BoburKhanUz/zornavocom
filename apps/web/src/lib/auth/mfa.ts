/**
 * 2FA (TOTP / tiklash kodi) tasdiqlash mantiqi — UI'dan mustaqil, test qilinadigan qism (SEC2-N01).
 *
 * Oqim: kirish javobida `mfaRequired: true` bo'lsa yoki istalgan so'rov `403 MFA_REQUIRED` qaytarsa,
 * klient 2FA oynasini ochadi va `POST /auth/mfa/verify { code }` chaqiradi. API 6 raqamli kodni TOTP,
 * qolganini tiklash kodi (`abcd-efgh`) deb tekshiradi.
 */
import { isApiError } from '@/lib/api/errors';

export type MfaMode = 'totp' | 'recovery';

export const MFA_ERROR_CODES = {
  required: 'MFA_REQUIRED',
  invalidCode: 'MFA_INVALID_CODE',
  notEnrolled: 'MFA_NOT_ENROLLED',
} as const;

/** Kiritilgan qiymatni API kutgan ko'rinishga keltiradi (bo'shliqlar olib tashlanadi). */
export function normalizeMfaCode(input: string, mode: MfaMode): string {
  if (mode === 'totp') return input.replace(/\D/g, '').slice(0, 6);
  const raw = input
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16);
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

/** Yuborishdan oldingi tekshiruv: TOTP — aniq 6 raqam; tiklash kodi — 8–16 harf/raqam. */
export function isValidMfaCode(code: string, mode: MfaMode): boolean {
  if (mode === 'totp') return /^\d{6}$/.test(code);
  const raw = code.replace(/-/g, '');
  return /^[a-z0-9]{8,16}$/.test(raw);
}

export const isMfaRequiredError = (e: unknown): boolean =>
  isApiError(e) && e.statusCode === 403 && e.code === MFA_ERROR_CODES.required;

/** API xatosini `mfa.errors.*` i18n kalitiga aylantiradi. */
export function mfaErrorKey(
  e: unknown,
): 'invalid' | 'notEnrolled' | 'tooMany' | 'expired' | 'network' | 'generic' {
  if (!isApiError(e)) return 'generic';
  if (e.code === MFA_ERROR_CODES.invalidCode) return 'invalid';
  if (e.code === MFA_ERROR_CODES.notEnrolled) return 'notEnrolled';
  if (e.statusCode === 429 || e.code === 'TOO_MANY_REQUESTS') return 'tooMany';
  if (e.statusCode === 401) return 'expired';
  if (e.statusCode === 0) return 'network';
  return 'generic';
}

/**
 * `403 MFA_REQUIRED` uchun global xabarchi: HTTP qatlami (lib/api/http.ts) chaqiradi, ilova (providers) tinglaydi va
 * 2FA oynasini ochadi. Modul darajasida — HTTP klienti React'ga bog'liq bo'lmasligi uchun.
 */
type Listener = () => void;
const listeners = new Set<Listener>();

export function onMfaRequired(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `/auth/*` yo'llari (kirish, chiqish, 2FA tasdiqlashning o'zi) global oynani ochmaydi — ular o'z oqimida ishlanadi. */
export function shouldSignalMfa(
  path: string,
  statusCode: number,
  code: string | undefined,
): boolean {
  return statusCode === 403 && code === MFA_ERROR_CODES.required && !path.startsWith('/auth/');
}

export function notifyMfaRequired(): void {
  for (const l of listeners) l();
}
