/**
 * Test muhiti (API testlari bilan bir xil qiymatlar). Integratsiya testlari uchun:
 *   TEST_DATABASE_URL, TEST_REDIS_URL, TEST_S3_ENDPOINT (MinIO) — bo'lmasa tegishli testlar o'tkazib yuboriladi.
 */
const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  APP_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://zornavo:zornavo@localhost:5432/zornavo_test?schema=public',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15',
  FIELD_ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')},2:${Buffer.alloc(32, 2).toString('base64')}`,
  FIELD_ENCRYPTION_ACTIVE_VERSION: '2',
  SMS_PROVIDERS: 'mock',
  WORKER_SCHEDULER_ENABLED: 'false',
  WORKER_DISABLE_HTTP: 'true',
};
for (const [k, v] of Object.entries(defaults)) {
  if (k === 'DATABASE_URL' || k === 'REDIS_URL' || k === 'NODE_ENV' || process.env[k] === undefined) process.env[k] = v;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('@nestjs/common').Logger.overrideLogger(false);
