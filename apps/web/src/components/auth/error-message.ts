'use client';

import { useTranslations } from 'next-intl';
import { ERROR_CODES, isApiError } from '@/lib/api';
import { useApiErrorText } from '@/lib/api/error-text';

/** Kirish shaklidan alohida fayl: xato matni kerak bo'lgan sahifalar butun shaklni yuklab olmasin. */
export function useErrorMessage() {
  const t = useTranslations('auth.errors');
  const apiText = useApiErrorText();
  return (e: unknown): string => {
    if (!isApiError(e)) return t('generic');
    switch (e.code) {
      case ERROR_CODES.otpInvalid:
        return t('otpInvalid');
      case ERROR_CODES.otpExpired:
        return t('otpExpired');
      case ERROR_CODES.tooManyRequests:
        return t('tooMany');
      case ERROR_CODES.invalidCredentials:
        return t('credentials');
      case ERROR_CODES.emailTaken:
        return t('emailTaken');
      case ERROR_CODES.registrationAccepted:
        return t('registrationAccepted');
      case ERROR_CODES.emailNotVerified:
        return t('emailNotVerified');
      case ERROR_CODES.accountExists:
        return t('accountExists');
      case ERROR_CODES.invalidEmailToken:
        return t('invalidToken');
      case ERROR_CODES.network:
        return t('network');
      default:
        return e.statusCode === 429 ? t('tooMany') : (apiText(e) ?? t('generic'));
    }
  };
}

/** "+998" dan keyingi 9 raqamni "90 123 45 67" ko'rinishida formatlash. */
export const formatLocal = (digits: string) => {
  const d = digits.slice(0, 9);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');
};
