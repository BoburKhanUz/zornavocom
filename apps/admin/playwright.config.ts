import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import path from 'node:path';
import { ADMIN_URL, API_URL, PW, apiEnv } from './e2e/env.mjs';

/**
 * Admin panel e2e — bitta konfiguratsiya, ikki to'plam (ikkalasi ham haqiqiy API, mock emas):
 *
 *  - `moderation` (`*.e2e.ts`): lokal API (apps/api/dist) + admin build'ni Playwright o'zi ishga tushiradi
 *    (PW_DATABASE_URL, PW_REDIS_URL, PW_API_PORT, PW_ADMIN_PORT). Avval: `pnpm test:e2e:prepare`.
 *  - `ops` (`*.spec.ts`: royalti, to'rt ko'z sozlamalar, sahifalar smoke): `apps/api/test/ui-e2e-server.ts`
 *    (test bazasini tozalab seed qiladi: ikki super admin + TOTP, royalti katalogi). `ADMIN_E2E_URL` berilsa —
 *    serverlar tashqarida ishga tushirilgan deb hisoblanadi (e2e/README.md); aks holda Playwright o'zi ko'taradi
 *    (TEST_DATABASE_URL, TEST_REDIS_URL kerak; portlar OPS_API_PORT/OPS_ADMIN_PORT).
 *
 * Tanlash: `E2E_SUITE=moderation|ops|all` (standart `all`). Brauzer: PW_CHROME yoki Playwright chromium.
 */
const suite = (process.env.E2E_SUITE ?? 'all') as 'moderation' | 'ops' | 'all';
const runModeration = suite !== 'ops';
const runOps = suite !== 'moderation';

const apiDir = path.resolve(import.meta.dirname, '../api');
const opsExternal = !!process.env.ADMIN_E2E_URL;
const opsApiPort = Number(process.env.OPS_API_PORT ?? 4105);
const opsAdminPort = Number(process.env.OPS_ADMIN_PORT ?? 3105);
const OPS_ADMIN_URL = process.env.ADMIN_E2E_URL ?? `http://localhost:${opsAdminPort}`;
// ops spec'lari seed natijasini shu fayldan o'qiydi (worker'lar konfiguratsiyani qayta yuklaydi — qiymat bir xil).
process.env.UI_E2E_STATE ??= path.resolve(import.meta.dirname, 'e2e/.ops-state.json');

const browser = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  launchOptions: {
    args: ['--disable-dev-shm-usage'],
    ...(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {}),
  },
};

const webServer: NonNullable<PlaywrightTestConfig['webServer']> = [];
if (runModeration) {
  webServer.push(
    {
      command: 'node dist/main.js',
      cwd: apiDir,
      env: apiEnv(),
      url: `${API_URL}/health`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: `pnpm exec next start -p ${PW.adminPort}`,
      env: { API_URL, USE_MOCKS: 'false', NODE_ENV: 'production' },
      url: `${ADMIN_URL}/health`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  );
}
if (runOps && !opsExternal) {
  const tsNode = 'node -r ts-node/register/transpile-only -r ./test/setup-env.ts';
  webServer.push(
    {
      // Test bazasi migratsiyasi (faqat *_test baza) → seed + API
      command: `${tsNode} test/global-setup.ts && ${tsNode} test/ui-e2e-server.ts`,
      cwd: apiDir,
      env: {
        TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
        TEST_REDIS_URL: process.env.TEST_REDIS_URL ?? '',
        UI_E2E_STATE: process.env.UI_E2E_STATE,
        API_PORT: String(opsApiPort),
        CORS_ORIGINS: OPS_ADMIN_URL,
      },
      url: `http://127.0.0.1:${opsApiPort}/health`,
      timeout: 180_000,
      reuseExistingServer: false,
    },
    {
      command: `pnpm exec next start -p ${opsAdminPort}`,
      env: {
        API_URL: `http://localhost:${opsApiPort}`,
        USE_MOCKS: 'false',
        NODE_ENV: 'production',
      },
      url: `${OPS_ADMIN_URL}/health`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  );
}

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  ...(runModeration ? { globalSetup: './e2e/global-setup.ts' } : {}),
  use: { trace: 'retain-on-failure' },
  projects: [
    ...(runModeration
      ? [
          {
            name: 'moderation',
            testMatch: /.*\.e2e\.ts$/,
            timeout: 90_000,
            use: { ...browser, baseURL: ADMIN_URL },
          },
        ]
      : []),
    ...(runOps
      ? [
          {
            name: 'ops',
            testMatch: /.*\.spec\.ts$/,
            use: { ...browser, baseURL: OPS_ADMIN_URL, locale: 'uz-UZ' },
          },
        ]
      : []),
  ],
  webServer,
});
