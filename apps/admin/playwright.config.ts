import { defineConfig, devices } from '@playwright/test';

/**
 * Admin panel e2e (real API). Oldindan ishga tushirilgan bo'lishi kerak:
 *  - API: `apps/api/test/ui-e2e-server.ts` (test bazasi, seed, UI_E2E_STATE fayli)
 *  - Admin: `API_URL=<api> USE_MOCKS=false next start -p 3105`
 * Muhit: ADMIN_E2E_URL (standart http://localhost:3105), UI_E2E_STATE (seed natijasi), E2E_SHOTS_DIR (skrinshotlar).
 * Batafsil: e2e/README.md.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.ADMIN_E2E_URL ?? 'http://localhost:3105',
    locale: 'uz-UZ',
    trace: 'retain-on-failure',
    launchOptions: { args: ['--disable-dev-shm-usage'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } }],
});
