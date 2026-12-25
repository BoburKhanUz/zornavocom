/**
 * Mock rejim (API'siz demo ma'lumotlar) xavfsizlik qoidasi — web ilovasi uchun.
 *  - faqat aniq yoqilganda: NEXT_PUBLIC_USE_MOCKS=true (yoki USE_MOCKS=true). Standart — o'chiq;
 *  - NODE_ENV=production'da ALLOW_MOCKS_IN_PROD=true bo'lmasa server ishga tushmaydi (fail closed);
 *  - production build'da mock kodi bundle'ga kirmaydi (`ZORNAVO_MOCKS_COMPILED`, next.config.ts),
 *    agar build vaqtida ALLOW_MOCKS_IN_PROD=true berilmagan bo'lsa.
 */
export class MockModeRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MockModeRefusedError';
  }
}

/** Build vaqtidagi konstanta (next.config.ts `env`); Next bo'lmagan muhitda (vitest) — NODE_ENV bo'yicha. */
export function mocksCompiled(): boolean {
  const flag = process.env.ZORNAVO_MOCKS_COMPILED;
  if (flag !== undefined) return flag === 'true';
  return process.env.NODE_ENV !== 'production';
}

type EnvLike = Record<string, string | undefined>;

/**
 * @param raw so'ralgan qiymat (runtime env yoki build vaqtidagi zaxira)
 * @returns mock yoqilganmi; ruxsat etilmagan holatda MockModeRefusedError
 */
export function resolveUseMocks(
  raw: string | undefined,
  env: EnvLike,
  compiled: boolean = mocksCompiled(),
): boolean {
  if ((raw ?? '').trim().toLowerCase() !== 'true') return false;
  if (env['NODE_ENV'] === 'production' && env['ALLOW_MOCKS_IN_PROD'] !== 'true') {
    throw new MockModeRefusedError(
      'NEXT_PUBLIC_USE_MOCKS=true productionda (NODE_ENV=production) rad etildi: mock rejimda soxta SMS kod va sessiyalar qabul qilinadi. ' +
        "NEXT_PUBLIC_USE_MOCKS=false qo'ying. Faqat demo stend uchun: ALLOW_MOCKS_IN_PROD=true (build va ishga tushishda).",
    );
  }
  if (!compiled) {
    throw new MockModeRefusedError(
      "NEXT_PUBLIC_USE_MOCKS=true, lekin mock kodi bu build'ga kiritilmagan. Demo image uchun build vaqtida ALLOW_MOCKS_IN_PROD=true bering.",
    );
  }
  return true;
}
