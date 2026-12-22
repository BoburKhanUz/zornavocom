import type { UserMe } from '@zornavo/shared';
import type { LoginResponse } from '@/api';
import { ApiError, ERROR_CODES, isApiError } from '@/api/errors';

/**
 * Kirish oqimining UI'dan ajratilgan logikasi (testlanadi). UI faqat natija turiga qarab
 * ekran/xabar tanlaydi.
 */
export interface AuthFlowDeps {
  requestPhoneOtp: (phone: string, captchaToken?: string) => Promise<{ resendAfterSec: number; ttlSec: number }>;
  verifyPhoneOtp: (phone: string, code: string) => Promise<LoginResponse>;
  emailLogin: (body: { email: string; password: string }) => Promise<LoginResponse>;
  setTokens: (tokens: LoginResponse) => Promise<void>;
  getMe: () => Promise<UserMe>;
  now?: () => number;
}

export type OtpRequestResult =
  | { kind: 'sent'; sentAt: number; resendAfterSec: number }
  | { kind: 'captcha' }
  | { kind: 'rate_limited'; retryAfterSec: number }
  | { kind: 'error'; code: string };

export type LoginResult =
  | { kind: 'ok'; user: UserMe; needsName: boolean }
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
    const user = await deps.getMe();
    return { kind: 'ok', user, needsName: Boolean(res.isNewUser) || !user.displayName.trim() };
  }

  function mapLoginError(e: unknown): LoginResult {
    if (!isApiError(e)) return { kind: 'error', code: 'UNKNOWN_ERROR' };
    switch (e.code) {
      case ERROR_CODES.otpInvalid:
        return { kind: 'invalid_code' };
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
    async requestOtp(phone: string, captchaToken?: string): Promise<OtpRequestResult> {
      try {
        const res = await deps.requestPhoneOtp(phone, captchaToken);
        return { kind: 'sent', sentAt: now(), resendAfterSec: res.resendAfterSec };
      } catch (e) {
        if (isApiError(e)) {
          if (e.code === ERROR_CODES.captchaRequired) return { kind: 'captcha' };
          if (e.code === ERROR_CODES.tooManyRequests) return { kind: 'rate_limited', retryAfterSec: retryAfter(e) };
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
