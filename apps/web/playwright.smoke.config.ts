import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import path from 'node:path';

/**
 * Ilovalararo smoke (`pnpm e2e:smoke`, docs/E2E.md): haqiqiy API (test bazasi, seed) + worker + web + studio + admin.
 * Serverlarni Playwright o'zi ko'taradi (production build'lar oldindan kerak — `scripts/e2e-smoke.sh` quradi).
 * Kerak: TEST_DATABASE_URL (`*_test` baza — TOZALANADI), TEST_REDIS_URL.
 * Portlar: SMOKE_API_PORT (57511), SMOKE_WORKER_PORT (57512, /health), SMOKE_CTL_PORT (57513),
 * SMOKE_WEB_PORT (3511), SMOKE_STUDIO_PORT (3512), SMOKE_ADMIN_PORT (3513).
 */
const root = path.resolve(import.meta.dirname, '../..');
const port = (name: string, def: number) => Number(process.env[name] ?? def);
export const SMOKE = {
  api: port('SMOKE_API_PORT', 57511),
  worker: port('SMOKE_WORKER_PORT', 57512),
  ctl: port('SMOKE_CTL_PORT', 57513),
  web: port('SMOKE_WEB_PORT', 3511),
  studio: port('SMOKE_STUDIO_PORT', 3512),
  admin: port('SMOKE_ADMIN_PORT', 3513),
};
const API_URL = `http://localhost:${SMOKE.api}`;
const WEB_URL = `http://localhost:${SMOKE.web}`;
const STUDIO_URL = `http://localhost:${SMOKE.studio}`;
const ADMIN_URL = `http://localhost:${SMOKE.admin}`;
// Spec'lar seed natijasini shu fayldan o'qiydi (worker'lar konfiguratsiyani qayta yuklaydi — qiymat bir xil).
process.env.SMOKE_STATE ??= path.resolve(import.meta.dirname, 'e2e-smoke/.state.json');
process.env.SMOKE_WEB_URL = WEB_URL;
process.env.SMOKE_STUDIO_URL = STUDIO_URL;
process.env.SMOKE_ADMIN_URL = ADMIN_URL;

const db = process.env.TEST_DATABASE_URL ?? '';
const redis = process.env.TEST_REDIS_URL ?? '';
if (!/_test\b/.test(db) || !redis) throw new Error('TEST_DATABASE_URL (*_test baza) va TEST_REDIS_URL kerak — baza tozalanadi');

const tsNode = 'node -r ts-node/register/transpile-only -r ./test/setup-env.ts';
/** API /health javob bermaguncha kutish (worker seed tugagach ishga tushsin). */
const waitApi = `node -e "const u='http://127.0.0.1:${SMOKE.api}/health';(async()=>{for(;;){try{if((await fetch(u)).ok)process.exit(0)}catch{}await new Promise(r=>setTimeout(r,500))}})()"`;
const testEnv = {
  // apps/api/test/setup-env.ts bilan bir xil kalitlar (worker ham shu bazani va shifrlash kalitlarini ishlatadi).
  NODE_ENV: 'test',
  APP_ENV: 'test',
  LOG_LEVEL: 'warn',
  DATABASE_URL: db,
  REDIS_URL: redis,
  FIELD_ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')},2:${Buffer.alloc(32, 2).toString('base64')}`,
  FIELD_ENCRYPTION_ACTIVE_VERSION: '2',
  SMS_PROVIDERS: 'mock',
  MAIL_TRANSPORT: 'console',
  TELEGRAM_BOT_TOKEN: '123456:TEST-BOT-TOKEN',
  SWAGGER_ENABLED: 'false',
  TRUST_PROXY: 'false',
};

const webServer: NonNullable<PlaywrightTestConfig['webServer']> = [
  {
    // Test bazasi migratsiyasi → tozalash + seed → API
    command: `${tsNode} test/global-setup.ts && ${tsNode} test/smoke-e2e-server.ts`,
    cwd: path.join(root, 'apps/api'),
    env: {
      TEST_DATABASE_URL: db,
      TEST_REDIS_URL: redis,
      SMOKE_STATE: process.env.SMOKE_STATE,
      API_PORT: String(SMOKE.api),
      SMOKE_CTL_PORT: String(SMOKE.ctl),
      CORS_ORIGINS: [WEB_URL, STUDIO_URL, ADMIN_URL].join(','),
      WEB_PUBLIC_URL: WEB_URL,
      COOKIE_SECURE: 'false',
    },
    url: `http://127.0.0.1:${SMOKE.api}/health`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: process.env.SMOKE_DEBUG ? 'pipe' : 'ignore',
  },
  {
    // Worker: faqat bildirishnoma navbatlari (moderatsiya hodisasi → reliz fan-out → inbox), cron o'chiq.
    command: `${waitApi} && node dist/apps/worker/src/main.js`,
    cwd: path.join(root, 'apps/worker'),
    env: {
      ...testEnv,
      WORKER_QUEUES: 'domain-events,notifications',
      WORKER_SCHEDULER_ENABLED: 'false',
      WORKER_METRICS_PORT: String(SMOKE.worker),
      PUBLIC_WEB_URL: WEB_URL,
    },
    url: `http://127.0.0.1:${SMOKE.worker}/health`,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: process.env.SMOKE_DEBUG ? 'pipe' : 'ignore',
  },
  {
    command: `pnpm exec next start -p ${SMOKE.web}`,
    cwd: path.join(root, 'apps/web'),
    env: { NEXT_PUBLIC_API_URL: API_URL, NEXT_PUBLIC_USE_MOCKS: 'false', NODE_ENV: 'production' },
    url: `${WEB_URL}/health`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
  {
    command: `pnpm exec next start -p ${SMOKE.studio}`,
    cwd: path.join(root, 'apps/studio'),
    env: { API_URL, USE_MOCKS: 'false', NODE_ENV: 'production' },
    url: `${STUDIO_URL}/health`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
  {
    command: `pnpm exec next start -p ${SMOKE.admin}`,
    cwd: path.join(root, 'apps/admin'),
    env: { API_URL, USE_MOCKS: 'false', NODE_ENV: 'production' },
    url: `${ADMIN_URL}/health`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
];

export default defineConfig({
  testDir: './e2e-smoke',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    launchOptions: { args: ['--disable-dev-shm-usage'] },
  },
  projects: [{ name: 'smoke' }],
  outputDir: process.env.SMOKE_OUTPUT_DIR ?? 'test-results/smoke',
  webServer,
});
