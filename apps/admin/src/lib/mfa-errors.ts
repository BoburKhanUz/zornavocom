import { errorCode } from './errors';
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

/**
 * Bootstrap (tizimda hali hech bir xodimda 2FA yo'q — birinchi super admin): API tokensiz enrolment uchun
 * birinchi omil bilan step-up talab qiladi (`403 STEP_UP_REQUIRED`). Kirish sahifasida xodim parolni hozirgina
 * kiritgan — shu parol bilan `POST /auth/step-up` (method: password) va amal bir marta takrorlanadi.
 * Token bilan enrolment yoki parol yo'q bo'lsa xato o'zgarishsiz qaytadi.
 */
export async function withBootstrapStepUp<T>(
  run: () => Promise<T>,
  opts: {
    enrolToken?: string;
    password?: string;
    stepUpPassword: (password: string) => Promise<void>;
  },
): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (errorCode(e) !== 'STEP_UP_REQUIRED' || opts.enrolToken || !opts.password) throw e;
    await opts.stepUpPassword(opts.password);
    return run();
  }
}
