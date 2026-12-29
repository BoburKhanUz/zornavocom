'use client';

import { firstValidationCode, isValidationCodeValue } from '@zornavo/shared';
import { useTranslations } from 'next-intl';
import { isApiError } from './errors';

/**
 * API xato kodi → `apiErrors.<CODE>` tarjimasi (lug'at @zornavo/shared'dan i18n/request.ts da qo'shiladi).
 * `VALIDATION_ERROR` bo'lsa — `details[]` dagi birinchi umumiy validatsiya kodi (`validationCodes.<KOD>`).
 * Noma'lum kod yoki API xatosi bo'lmasa — `null` (chaqiruvchi o'z umumiy matnini ko'rsatadi).
 */
export function useApiErrorText() {
  const t = useTranslations('apiErrors');
  const v = useTranslations('validationCodes');
  return (e: unknown): string | null => {
    if (!isApiError(e)) return null;
    if (e.code === 'VALIDATION_ERROR') {
      const code = firstValidationCode(e.details);
      if (code) return v(code);
    }
    // Faqat ma'lum kodlar (`X_Y`) qidiriladi; lug'at matnlari sahifa bilan keladi, jadvalning o'zi JavaScript'ga kirmaydi.
    return /^[A-Z0-9_]+$/.test(e.code) && t.has(e.code) ? t(e.code) : null;
  };
}

/** Zod `message` (yoki boshqa qiymat) umumiy validatsiya kodi bo'lsa — tarjimasi (`validationCodes.*`), aks holda null. */
export function useValidationText() {
  const v = useTranslations('validationCodes');
  return (message: unknown): string | null => (isValidationCodeValue(message) ? v(message) : null);
}
