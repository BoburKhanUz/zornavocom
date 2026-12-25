/**
 * Test muhiti (API testlari bilan bir xil qiymatlar). Integratsiya testlari uchun:
 *   TEST_DATABASE_URL, TEST_REDIS_URL, TEST_S3_ENDPOINT (MinIO) — bo'lmasa tegishli testlar o'tkazib yuboriladi.
 */
/**
 * Worker testlari API e2e bilan (turbo) bir vaqtda ishlaydi: umumiy Redis DB'da BullMQ navbatlari aralashib ketadi
 * (worker API testlarining vazifalarini olib ketadi). Shuning uchun worker alohida Redis DB ishlatadi:
 * `WORKER_TEST_REDIS_URL` yoki TEST_REDIS_URL'dagi DB raqamidan keyingisi (15 → 14).
 */
function workerRedisUrl(base: string | undefined): string | undefined {
  if (process.env.WORKER_TEST_REDIS_URL) return process.env.WORKER_TEST_REDIS_URL;
  if (!base) return undefined;
  const u = new URL(base);
  const db = Number(u.pathname.replace('/', '') || '0');
  u.pathname = `/${Number.isFinite(db) ? (db + 15) % 16 : 14}`;
  return u.toString();
}
const isolatedRedis = workerRedisUrl(process.env.TEST_REDIS_URL);
if (isolatedRedis) process.env.TEST_REDIS_URL = isolatedRedis;

const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  APP_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ??
    'postgresql://zornavo:zornavo@localhost:5432/zornavo_test?schema=public',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15',
  FIELD_ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')},2:${Buffer.alloc(32, 2).toString('base64')}`,
  FIELD_ENCRYPTION_ACTIVE_VERSION: '2',
  SMS_PROVIDERS: 'mock',
  WORKER_SCHEDULER_ENABLED: 'false',
  WORKER_DISABLE_HTTP: 'true',
};
for (const [k, v] of Object.entries(defaults)) {
  if (k === 'DATABASE_URL' || k === 'REDIS_URL' || k === 'NODE_ENV' || process.env[k] === undefined)
    process.env[k] = v;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('@nestjs/common').Logger.overrideLogger(false);
