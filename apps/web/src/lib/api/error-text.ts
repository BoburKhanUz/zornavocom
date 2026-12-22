'use client';

import { isKnownApiErrorCode } from '@zornavo/shared';
import { useTranslations } from 'next-intl';
import { isApiError } from './errors';

/**
 * API xato kodi → `apiErrors.<CODE>` tarjimasi (lug'at @zornavo/shared'dan i18n/request.ts da qo'shiladi).
 * Noma'lum kod yoki API xatosi bo'lmasa — `null` (chaqiruvchi o'z umumiy matnini ko'rsatadi).
 */
export function useApiErrorText() {
  const t = useTranslations('apiErrors');
  return (e: unknown): string | null => {
    if (!isApiError(e) || !isKnownApiErrorCode(e.code)) return null;
    return t.has(e.code) ? t(e.code) : null;
  };
}
