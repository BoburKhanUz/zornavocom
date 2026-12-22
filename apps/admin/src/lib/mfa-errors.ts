import type { AdminKey } from './i18n';

/** API 2FA enrolment xato kodlari → i18n kalitlari. */
export function enrolErrorKey(code: string | null): AdminKey {
  switch (code) {
    case 'MFA_ENROLMENT_TOKEN_REQUIRED':
      return 'login.errEnrolRequired';
    case 'MFA_ENROLMENT_TOKEN_INVALID':
      return 'login.errEnrolInvalid';
    case 'MFA_ALREADY_ENABLED':
      return 'login.errAlreadyEnabled';
    case 'RATE_LIMITED':
    case 'TOO_MANY_REQUESTS':
      return 'login.locked';
    default:
      return 'auth.invalidCode';
  }
}
