import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { ADMIN_URL, API_URL, PW, apiEnv } from './e2e/env.mjs';

/**
 * Admin panel e2e: haqiqiy lokal API (apps/api/dist) + admin production build (`pnpm build` dan keyin).
 * Kerak: PostgreSQL va Redis (PW_DATABASE_URL, PW_REDIS_URL). Avval: `pnpm test:e2e:prepare`.
 * Brauzer: PW_CHROME (masalan /usr/bin/google-chrome) yoki Playwright chromium.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts$/,
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: ADMIN_URL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: path.resolve(import.meta.dirname, '../api'),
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
  ],
});
