/**
 * Ommaviy sozlamalar. Bitta Docker image staging va production'ga xizmat qilishi uchun qiymatlar
 * ishga tushish vaqtida serverdan o'qiladi (API_URL, CDN_URL, TURNSTILE_SITE_KEY, USE_MOCKS) va
 * root layout orqali brauzerga uzatiladi. NEXT_PUBLIC_* — faqat lokal ishlab chiqish uchun zaxira.
 *
 * Mock rejim (API'siz namuna ma'lumotlar) xavfsizlik qoidasi:
 *  - faqat aniq yoqilganda: USE_MOCKS=true (yoki NEXT_PUBLIC_USE_MOCKS=true). Standart — o'chiq;
 *  - NODE_ENV=production'da ALLOW_MOCKS_IN_PROD=true bo'lmasa ishga tushish rad etiladi (fail closed);
 *  - production build'da mock kodi bundle'ga umuman kirmaydi (`ZORNAVO_MOCKS_COMPILED`, next.config.ts),
 *    agar build vaqtida ALLOW_MOCKS_IN_PROD=true berilmagan bo'lsa.
 */
export interface RuntimeConfig {
  apiUrl: string;
  cdnUrl: string;
  turnstileSiteKey: string;
  useMocks: boolean;
}

export class MockModeRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MockModeRefusedError';
  }
}

type EnvLike = Record<string, string | undefined>;

/**
 * Build vaqtidagi konstanta: mock kodi bundle'ga kiritilganmi. next.config.ts `env` orqali yoziladi
 * ("true" faqat `next dev` yoki ALLOW_MOCKS_IN_PROD=true bilan yig'ilgan build'da). Next bo'lmagan
 * muhitda (vitest) — NODE_ENV production bo'lmasa true.
 */
export function mocksCompiled(): boolean {
  const flag = process.env.ZORNAVO_MOCKS_COMPILED;
  if (flag !== undefined) return flag === 'true';
  return process.env.NODE_ENV !== 'production';
}

/**
 * USE_MOCKS qiymatini xavfsiz talqin qiladi. Yoqilmagan bo'lsa false; productionda ruxsatsiz
 * yoki mock kodi build'ga kirmagan bo'lsa — MockModeRefusedError (ilova ishlamaydi, jim mock emas).
 */
export function resolveUseMocks(env: EnvLike, compiled: boolean = mocksCompiled()): boolean {
  const raw = (env['USE_MOCKS'] || env['NEXT_PUBLIC_USE_MOCKS'] || '').trim().toLowerCase();
  if (raw !== 'true') return false;
  if (env['NODE_ENV'] === 'production' && env['ALLOW_MOCKS_IN_PROD'] !== 'true') {
    throw new MockModeRefusedError(
      'USE_MOCKS=true productionda (NODE_ENV=production) rad etildi: mock rejimda soxta OTP/TOTP va sessiyalar qabul qilinadi. ' +
        "USE_MOCKS=false qo'ying. Faqat demo stend uchun: ALLOW_MOCKS_IN_PROD=true (build va ishga tushishda).",
    );
  }
  if (!compiled) {
    throw new MockModeRefusedError(
      "USE_MOCKS=true, lekin mock kodi bu build'ga kiritilmagan. Demo image uchun build vaqtida ALLOW_MOCKS_IN_PROD=true bering.",
    );
  }
  return true;
}

/** Faqat serverda (layout, middleware, instrumentation): muhit o'zgaruvchilarini ishga tushish vaqtida o'qiydi. */
export function readServerRuntimeConfig(): RuntimeConfig {
  const env = process.env;
  return {
    apiUrl: env['API_URL'] || env.NEXT_PUBLIC_API_URL || 'http://localhost:4000',
    cdnUrl: env['CDN_URL'] || env.NEXT_PUBLIC_CDN_URL || '',
    turnstileSiteKey: env['TURNSTILE_SITE_KEY'] || env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '',
    useMocks: resolveUseMocks(env as EnvLike),
  };
}

let runtime: RuntimeConfig | null = null;

/** Brauzerda: server layout uzatgan konfiguratsiyani o'rnatadi (birinchi renderdan oldin). */
export function setRuntimeConfig(c: RuntimeConfig) {
  // Mock kodi build'da bo'lmasa, server nima desa ham haqiqiy API ishlatiladi.
  runtime = { ...c, useMocks: c.useMocks && mocksCompiled() };
}

function current(): RuntimeConfig {
  if (runtime) return runtime;
  return {
    apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
    cdnUrl: process.env.NEXT_PUBLIC_CDN_URL ?? '',
    turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '',
    useMocks: process.env.NEXT_PUBLIC_USE_MOCKS === 'true' && mocksCompiled(),
  };
}

export const publicEnv = {
  get apiUrl() {
    return current().apiUrl;
  },
  get cdnUrl() {
    return current().cdnUrl;
  },
  get turnstileSiteKey() {
    return current().turnstileSiteKey;
  },
  /** Mock rejim: faqat aniq yoqilganda (USE_MOCKS=true) va faqat dev/demo build'larda. */
  get useMocks() {
    return current().useMocks;
  },
};
