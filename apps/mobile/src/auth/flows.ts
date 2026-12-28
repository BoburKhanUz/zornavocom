import type { UserMe } from '@zornavo/shared';
import type { LoginResponse } from '@/api';
import { ApiError, ERROR_CODES, isApiError } from '@/api/errors';
import { isValidMfaCode, normalizeMfaCode, type MfaMode } from './mfa';

/**
 * Kirish oqimining UI'dan ajratilgan logikasi (testlanadi). UI faqat natija turiga qarab
 * ekran/xabar tanlaydi.
 */
export interface AuthFlowDeps {
  requestPhoneOtp: (
    phone: string,
    captchaToken?: string,
  ) => Promise<{ resendAfterSec: number; ttlSec: number }>;
  verifyPhoneOtp: (phone: string, code: string) => Promise<LoginResponse>;
  emailLogin: (body: { email: string; password: string }) => Promise<LoginResponse>;
  setTokens: (tokens: LoginResponse) => Promise<void>;
  getMe: () => Promise<UserMe>;
  /** `POST /auth/mfa/verify` (joriy sessiya tokeni bilan) — 2FA tasdiqlangan yangi tokenlar. */
  verifyMfa?: (code: string) => Promise<LoginResponse>;
  now?: () => number;
}

export type OtpRequestResult =
  | { kind: 'sent'; sentAt: number; resendAfterSec: number }
  | { kind: 'captcha' }
  | { kind: 'rate_limited'; retryAfterSec: number }
  | { kind: 'error'; code: string };

export type LoginResult =
  | { kind: 'ok'; user: UserMe; needsName: boolean }
  /** SEC2-N01: akkauntda 2FA yoqilgan — sessiya hali tasdiqlanmagan, 2FA ekrani ochilishi kerak. */
  | { kind: 'mfa_required' }
  | { kind: 'invalid_format' }
  | { kind: 'mfa_not_enrolled' }
  | { kind: 'invalid_code' }
  | { kind: 'expired_code' }
  | { kind: 'invalid_credentials' }
  | { kind: 'rate_limited'; retryAfterSec: number }
  | { kind: 'error'; code: string };

function retryAfter(e: ApiError): number {
  const d = e.details as { retryAfterSec?: unknown } | undefined;
  return typeof d?.retryAfterSec === 'number' ? d.retryAfterSec : 60;
}

export function createAuthFlows(deps: AuthFlowDeps) {
  const now = deps.now ?? Date.now;

  async function finishLogin(res: LoginResponse): Promise<LoginResult> {
    await deps.setTokens(res);
    // Tokenlar saqlanadi (2FA tasdiqlash shu sessiya bilan), lekin foydalanuvchi hali "kirgan" emas.
    if (res.mfaRequired) return { kind: 'mfa_required' };
    const user = await deps.getMe();
    return { kind: 'ok', user, needsName: Boolean(res.isNewUser) || !user.displayName.trim() };
  }

  function mapLoginError(e: unknown): Exclude<LoginResult, { kind: 'ok' | 'mfa_required' }> {
    if (!isApiError(e)) return { kind: 'error', code: 'UNKNOWN_ERROR' };
    switch (e.code) {
      case ERROR_CODES.otpInvalid:
      case 'MFA_INVALID_CODE':
        return { kind: 'invalid_code' };
      case 'MFA_NOT_ENROLLED':
        return { kind: 'mfa_not_enrolled' };
      case ERROR_CODES.otpExpired:
        return { kind: 'expired_code' };
      case ERROR_CODES.invalidCredentials:
        return { kind: 'invalid_credentials' };
      case ERROR_CODES.tooManyRequests:
        return { kind: 'rate_limited', retryAfterSec: retryAfter(e) };
      default:
        return { kind: 'error', code: e.code };
    }
  }

  return {
    /** Kirishdan oldingi so'rov xatosi (masalan Telegram havolasi) — ekran xabari uchun. */
    toLoginError: mapLoginError,
    async requestOtp(phone: string, captchaToken?: string): Promise<OtpRequestResult> {
      try {
        const res = await deps.requestPhoneOtp(phone, captchaToken);
        return { kind: 'sent', sentAt: now(), resendAfterSec: res.resendAfterSec };
      } catch (e) {
        if (isApiError(e)) {
          if (e.code === ERROR_CODES.captchaRequired) return { kind: 'captcha' };
          if (e.code === ERROR_CODES.tooManyRequests)
            return { kind: 'rate_limited', retryAfterSec: retryAfter(e) };
          return { kind: 'error', code: e.code };
        }
        return { kind: 'error', code: 'UNKNOWN_ERROR' };
      }
    },
    async verifyOtp(phone: string, code: string): Promise<LoginResult> {
      try {
        return await finishLogin(await deps.verifyPhoneOtp(phone, code));
      } catch (e) {
        return mapLoginError(e);
      }
    },
    async loginWithEmail(email: string, password: string): Promise<LoginResult> {
      try {
        return await finishLogin(await deps.emailLogin({ email: email.trim(), password }));
      } catch (e) {
        return mapLoginError(e);
      }
    },
    /** 2FA kodi (TOTP yoki tiklash kodi) bilan joriy sessiyani tasdiqlash. */
    async verifyMfa(input: string, mode: MfaMode): Promise<LoginResult> {
      const code = normalizeMfaCode(input, mode);
      if (!isValidMfaCode(code, mode)) return { kind: 'invalid_format' };
      if (!deps.verifyMfa) return { kind: 'error', code: 'UNSUPPORTED' };
      try {
        return await finishLogin(await deps.verifyMfa(code));
      } catch (e) {
        return mapLoginError(e);
      }
    },
    /** Google/Telegram kabi provayderlar uchun umumiy yakun. */
    finishLogin: async (fn: () => Promise<LoginResponse>): Promise<LoginResult> => {
      try {
        return await finishLogin(await fn());
      } catch (e) {
        return mapLoginError(e);
      }
    },
  };
}
