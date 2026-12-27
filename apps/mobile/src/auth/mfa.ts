/**
 * 2FA (TOTP / tiklash kodi) yordamchilari — UI'dan mustaqil (SEC2-N01). Web (`apps/web/src/lib/auth/mfa.ts`) bilan
 * bir xil qoidalar: TOTP — 6 raqam; tiklash kodi — `abcd-efgh` (API kichik harf/raqamga keltirib tekshiradi).
 */
export type MfaMode = 'totp' | 'recovery';

export const MFA_REQUIRED = 'MFA_REQUIRED';

export function normalizeMfaCode(input: string, mode: MfaMode): string {
  if (mode === 'totp') return input.replace(/\D/g, '').slice(0, 6);
  const raw = input
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16);
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

export function isValidMfaCode(code: string, mode: MfaMode): boolean {
  if (mode === 'totp') return /^\d{6}$/.test(code);
  return /^[a-z0-9]{8,16}$/.test(code.replace(/-/g, ''));
}

/** `/auth/*` yo'llari global 2FA ekraniga yo'naltirmaydi (kirish oqimi o'zi ishlaydi). */
export const shouldSignalMfa = (path: string, status: number, code: string | undefined): boolean =>
  status === 403 && code === MFA_REQUIRED && !path.startsWith('/auth/');

function base64UrlDecode(s: string): string | null {
  try {
    const b64 = s
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(s.length / 4) * 4, '=');
    if (typeof globalThis.atob !== 'function') return null;
    return globalThis.atob(b64);
  } catch {
    return null;
  }
}

/**
 * Saqlangan access token 2FA kutilayotgan sessiyaga tegishlimi (`mfae: true`, `mfa: false`). Imzo tekshirilmaydi —
 * bu faqat UI qarori (qaysi ekran); himoya API tomonida.
 */
export function isMfaPendingToken(accessToken: string | null | undefined): boolean {
  const part = accessToken?.split('.')[1];
  if (!part) return false;
  const json = base64UrlDecode(part);
  if (!json) return false;
  try {
    const p = JSON.parse(json) as { mfa?: unknown; mfae?: unknown };
    return p.mfae === true && p.mfa !== true;
  } catch {
    return false;
  }
}
