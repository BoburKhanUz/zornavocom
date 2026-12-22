import type { TFunction } from 'i18next';
import type { LoginResult, OtpRequestResult } from '@/auth/flows';

export function loginErrorMessage(t: TFunction, r: Exclude<LoginResult, { kind: 'ok' }> | Extract<OtpRequestResult, { kind: 'rate_limited' | 'error' }>): string {
  switch (r.kind) {
    case 'invalid_code':
      return t('auth.otpInvalid');
    case 'expired_code':
      return t('auth.otpExpired');
    case 'invalid_credentials':
      return t('auth.invalidCredentials');
    case 'rate_limited':
      return t('auth.rateLimited', { sec: r.retryAfterSec });
    default:
      return r.code === 'NETWORK_ERROR' ? t('errors.network') : t('errors.generic');
  }
}
