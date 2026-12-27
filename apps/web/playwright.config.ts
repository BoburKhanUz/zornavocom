import { defineConfig, devices } from '@playwright/test';

/**
 * Web ↔ haqiqiy API e2e (mock emas). Oldindan ishga tushirilgan bo'lishi kerak:
 *  - API (MAIL_TRANSPORT=console, logi E2E_API_LOG fayliga yoziladi — tasdiqlash havolasi shu yerdan o'qiladi),
 *  - seed qilingan PostgreSQL + Redis,
 *  - web (`NEXT_PUBLIC_USE_MOCKS=false`, `NEXT_PUBLIC_API_URL` → API).
 * Batafsil: e2e/README.md. `pnpm --filter @zornavo/web e2e`.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_WEB_URL ?? 'http://localhost:3000',
    locale: 'uz-UZ',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], deviceScaleFactor: 1 } }],
});
