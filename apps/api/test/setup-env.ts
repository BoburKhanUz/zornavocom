/**
 * Test muhiti. PostgreSQL va Redis lokal ishlab turishi kerak:
 *   TEST_DATABASE_URL (default: postgresql://zornavo:zornavo@localhost:5432/zornavo_test)
 *   TEST_REDIS_URL    (default: redis://localhost:6379/15)
 */
const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  APP_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ??
    'postgresql://zornavo:zornavo@localhost:5432/zornavo_test?schema=public',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdef',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789abcdef',
  OTP_SECRET: 'test-otp-secret-0123456789abcdef',
  CDN_SIGNING_SECRET: 'test-cdn-secret-0123456789abcdef',
  FIELD_ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')},2:${Buffer.alloc(32, 2).toString('base64')}`,
  FIELD_ENCRYPTION_ACTIVE_VERSION: '2',
  SMS_PROVIDERS: 'mock',
  CORS_ORIGINS: 'http://localhost:3000',
  TELEGRAM_BOT_TOKEN: '123456:TEST-BOT-TOKEN',
  TELEGRAM_BOT_NAME: 'zornavo_test_bot',
  TELEGRAM_BOT_POLLING: 'false',
  APPLE_CLIENT_IDS: 'uz.zornavo.app,uz.zornavo.web',
  MAIL_TRANSPORT: 'console',
  WEB_PUBLIC_URL: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  TRUST_PROXY: 'false',
  // Sekin CI mashinasida event-loop kechikishi testlarni tasodifan 503 qilmasin; load-shed.e2e-spec o'zi yoqadi.
  LOAD_SHED_ENABLED: 'false',
};
for (const [k, v] of Object.entries(defaults)) {
  if (k === 'DATABASE_URL' || k === 'REDIS_URL' || process.env[k] === undefined || k === 'NODE_ENV')
    process.env[k] = v;
}

// Testlarda Nest logger shovqinini o'chiramiz.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('@nestjs/common').Logger.overrideLogger(false);
