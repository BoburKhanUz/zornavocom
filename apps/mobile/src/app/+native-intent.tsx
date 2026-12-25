import { validateDeepLink } from '@/lib/deeplink';
import { logger } from '@/lib/logger';

/**
 * Tizimdan keladigan har bir havola (deep link, universal link, push) shu yerdan o'tadi.
 * Noma'lum host yoki marshrut — bosh sahifa (yoki joriy ekranda qolish).
 */
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string | null {
  try {
    const safe = validateDeepLink(path);
    if (safe) return safe;
    logger.warn('Rad etilgan havola');
    return initial ? '/' : null;
  } catch {
    return initial ? '/' : null;
  }
}
