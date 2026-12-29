import type { TFunction } from 'i18next';
import type { LoginResult, OtpRequestResult } from '@/auth/flows';
import { apiErrorText } from '@/i18n';

export function loginErrorMessage(
  t: TFunction,
  r:
    | Exclude<LoginResult, { kind: 'ok' | 'mfa_required' }>
    | Extract<OtpRequestResult, { kind: 'rate_limited' | 'error' }>,
  /** Bot sozlangan bo'lsa SMS ishlamaganda Telegram tugmasi aytiladi. */
  opts: { telegramBot?: string | null } = {},
): string {
  switch (r.kind) {
    case 'invalid_code':
      return t('auth.otpInvalid');
    case 'expired_code':
      return t('auth.otpExpired');
    case 'invalid_credentials':
      return t('auth.invalidCredentials');
    case 'rate_limited':
      return t('auth.rateLimited', { sec: r.retryAfterSec });
    case 'invalid_format':
      return t('mfa.errorFormat');
    case 'mfa_not_enrolled':
      return t('mfa.errorNotEnrolled');
    default:
      switch (r.code) {
        case 'NETWORK_ERROR':
          return t('errors.network');
        case 'EMAIL_NOT_VERIFIED':
          return t('auth.emailNotVerified');
        case 'ACCOUNT_EXISTS':
          return t('auth.accountExists');
        case 'INVALID_APPLE_TOKEN':
        case 'INVALID_GOOGLE_TOKEN':
        case 'INVALID_TELEGRAM_AUTH':
          return t('auth.providerFailed');
        case 'SMS_UNAVAILABLE':
        case 'SMS_SEND_FAILED':
        case 'SMS_BUDGET_EXCEEDED':
          if (opts.telegramBot) return t('auth.smsUseTelegram');
          return apiErrorText(r.code) ?? t('errors.generic');
        default:
          return apiErrorText(r.code) ?? t('errors.generic');
      }
  }
}
