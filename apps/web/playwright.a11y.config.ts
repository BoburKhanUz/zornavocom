import { defineConfig, devices } from '@playwright/test';

/**
 * Web a11y tekshiruvi (`pnpm --filter @zornavo/web e2e:a11y`): mock rejimdagi web (`NEXT_PUBLIC_USE_MOCKS=true`,
 * `next dev` — React ogohlantirishlari, masalan "button ichida button", faqat dev'da chiqadi) asosiy sahifalarda
 * brauzer konsolini (xato/ogohlantirish) va axe-core (WCAG 2.1 A/AA) serious/critical buzilishlarini tekshiradi.
 * Server oldindan ishga tushiriladi: `A11Y_WEB_URL` (standart http://localhost:3000). turbo `test` ga kirmaydi.
 */
export default defineConfig({
  testDir: './e2e-a11y',
  timeout: 240_000,
  expect: { timeout: 30_000 },
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.A11Y_WEB_URL ?? 'http://localhost:3000',
    locale: 'uz-UZ',
    launchOptions: { args: ['--disable-dev-shm-usage'] },
    trace: 'retain-on-failure',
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
