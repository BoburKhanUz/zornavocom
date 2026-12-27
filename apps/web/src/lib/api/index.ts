import { getRuntimeConfig, serverApiBaseUrl } from '../runtime-config';
import type { ZornavoApi } from './types';

/**
 * Ilova bo'ylab yagona API klienti.
 * NEXT_PUBLIC_USE_MOCKS=true (faqat dev/demo build) bo'lsa mock qatlam, aks holda haqiqiy HTTP API.
 * Sozlamalar ish vaqtida o'qiladi (runtime-config), shuning uchun klient birinchi murojaatda yaratiladi.
 */
function create(): ZornavoApi {
  const config = getRuntimeConfig();
  // `process.env.ZORNAVO_MOCKS_COMPILED` build vaqtida "true"/"false" bilan almashtiriladi (next.config.ts):
  // production build'da shart doim false — mock qatlam (soxta OTP, demo sessiya) bundle'ga kirmaydi.
  if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && config.useMocks) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./mock') as typeof import('./mock')).createMockApi(
      typeof window === 'undefined' ? { latencyMs: 0 } : {},
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('./http') as typeof import('./http')).createHttpApi(
    typeof window === 'undefined' ? serverApiBaseUrl() : config.apiUrl,
  );
}

let instance: ZornavoApi | null = null;

/** Dangasa (lazy) singleton: `api.home()` birinchi chaqirilganda runtime sozlamalar bilan yaratiladi. */
export const api: ZornavoApi = new Proxy({} as ZornavoApi, {
  get(_target, prop) {
    instance ??= create();
    return instance[prop as keyof ZornavoApi];
  },
});
export * from './errors';
export type * from './schemas';
export type { ZornavoApi } from './types';
