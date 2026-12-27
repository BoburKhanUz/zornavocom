import { defineConfig, devices } from '@playwright/test';

/**
 * Studio brauzer e2e — HAQIQIY lokal API'ga qarshi (mock emas). Oldindan ishga tushiring:
 *   - API (SMS_PROVIDERS=mock, log fayli STUDIO_E2E_API_LOG ga yoziladi — OTP shu yerdan o'qiladi),
 *   - S3 mos xotira (CORS: ExposeHeaders ETag), Postgres (urug': apps/api/test/studio-browser-seed.ts), Redis,
 *   - studio: `next start -p 3001` (API_URL=…).
 * Batafsil: e2e/README.md. `pnpm test:e2e` (turbo `test` ga kirmaydi).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: process.env.STUDIO_E2E_BASE_URL ?? 'http://localhost:3001',
    locale: 'en-US',
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    launchOptions: { args: ['--disable-dev-shm-usage'] },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        deviceScaleFactor: 1,
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
