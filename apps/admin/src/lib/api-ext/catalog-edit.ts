import { errorCode } from '../errors';

/**
 * Yangi muqova bir necha soniya qayta ishlanadi: API tayyor bo'lguncha `COVER_NOT_READY` qaytaradi.
 * Shu xatoda saqlash qayta uriniladi, boshqa xatolar darhol chiqadi.
 */
export async function saveWhenCoverReady<T>(
  save: () => Promise<T>,
  opts: { attempts?: number; delayMs?: number; onWait?: () => void } = {},
): Promise<T> {
  const { attempts = 45, delayMs = 2000, onWait } = opts;
  for (let i = 1; ; i++) {
    try {
      return await save();
    } catch (e) {
      if (errorCode(e) !== 'COVER_NOT_READY' || i >= attempts) throw e;
      onWait?.();
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
