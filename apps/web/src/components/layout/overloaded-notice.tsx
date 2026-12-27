'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { onOverloaded } from '@/lib/api/retry';
import { toast } from '@/stores/toast';

/** Bir toast ko'pi bilan shuncha ms da bir marta (parallel so'rovlar bir vaqtda taslim bo'lishi mumkin). */
const THROTTLE_MS = 5000;

/**
 * API qayta urinishlardan keyin ham `503 OVERLOADED` / `429` qaytarsa — foydalanuvchiga
 * `apiErrors.OVERLOADED` (4 til) matni bilan xabar.
 */
export function OverloadedNotice() {
  const t = useTranslations('apiErrors');
  useEffect(() => {
    let last = 0;
    return onOverloaded(() => {
      const now = Date.now();
      if (now - last < THROTTLE_MS) return;
      last = now;
      toast({ message: t('OVERLOADED'), tone: 'error' });
    });
  }, [t]);
  return null;
}
