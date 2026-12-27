/** Admin Playwright e2e muhiti: lokal API + Postgres + Redis (o'zgaruvchilar bilan qayta sozlanadi). */
export const PW = {
  databaseUrl:
    process.env.PW_DATABASE_URL ??
    'postgresql://zornavo:zornavo@localhost:5432/zornavo_pw?schema=public',
  redisUrl: process.env.PW_REDIS_URL ?? 'redis://localhost:6379/14',
  apiPort: Number(process.env.PW_API_PORT ?? 57444),
  adminPort: Number(process.env.PW_ADMIN_PORT ?? 58444),
  superEmail: 'super.e2e@zornavo.local',
  superPassword: 'Super-admin-e2e-Passw0rd',
};
export const API_URL = `http://localhost:${PW.apiPort}`;
export const ADMIN_URL = `http://localhost:${PW.adminPort}`;

/** Lokal API uchun test kalitlari (haqiqiy maxfiy kalitlar emas). */
/** @returns {Record<string, string>} */
export function apiEnv() {
  return {
    NODE_ENV: 'development',
    APP_ENV: 'local',
    LOG_LEVEL: 'warn',
    API_PORT: String(PW.apiPort),
    DATABASE_URL: PW.databaseUrl,
    REDIS_URL: PW.redisUrl,
    JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef',
    JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef',
    OTP_SECRET: 'e2e-otp-secret-0123456789abcdef',
    CDN_SIGNING_SECRET: 'e2e-cdn-secret-0123456789abcdef',
    FIELD_ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 7).toString('base64')}`,
    FIELD_ENCRYPTION_ACTIVE_VERSION: '1',
    SMS_PROVIDERS: 'mock',
    CORS_ORIGINS: ADMIN_URL,
    COOKIE_SECURE: 'false',
    TELEGRAM_BOT_TOKEN: '123456:E2E-BOT-TOKEN',
    SWAGGER_ENABLED: 'false',
    TRUST_PROXY: 'false',
    SUPER_ADMIN_EMAIL: PW.superEmail,
    SUPER_ADMIN_PASSWORD: PW.superPassword,
    SEED_DEMO: 'false',
  };
}
