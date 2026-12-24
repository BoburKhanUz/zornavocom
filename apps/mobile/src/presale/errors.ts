import { ApiError } from '@/api/errors';
import { apiErrorText } from '@/i18n';
import { StoreBillingError } from './storeBilling';

/** Xato → foydalanuvchi matni (do'kon sabablari `presale` nomlar maydonida, API kodlari — umumiy `apiErrors`). */
export function presaleErrorText(e: unknown, t: (k: string) => string): string {
  if (e instanceof StoreBillingError) return t(`errors.${e.reason}`);
  if (e instanceof ApiError) return apiErrorText(e.code, e.details) ?? t('errors.failed');
  return t('errors.failed');
}
