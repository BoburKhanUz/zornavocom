import { defineConfig, devices } from '@playwright/test';

/**
 * Ko'p tilli SEO tekshiruvi (`pnpm --filter @zornavo/web e2e:seo`): mock rejimdagi web (`NEXT_PUBLIC_USE_MOCKS=true`)
 * ommaviy sahifalarida `<head>` da 5 ta hreflang havolasi (4 til + x-default) va `?lang=` bo'yicha `<html lang>`.
 * `SEO_WEB_URL` berilsa — oldindan ishga tushirilgan serverga ulanadi, aks holda `next dev` ni o'zi ko'taradi.
 * turbo `test` ga kirmaydi (brauzer kerak).
 */
const port = Number(process.env.SEO_WEB_PORT ?? 3517);
const external = process.env.SEO_WEB_URL;
const baseURL = external ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e-seo',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    locale: 'en-US',
    launchOptions: { args: ['--disable-dev-shm-usage'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], deviceScaleFactor: 1 } }],
  webServer: external
    ? undefined
    : {
        command: `pnpm exec next dev -p ${port}`,
        env: {
          NEXT_PUBLIC_USE_MOCKS: 'true',
          NEXT_PUBLIC_SITE_URL: baseURL,
          NEXT_TELEMETRY_DISABLED: '1',
        },
        url: `${baseURL}/health`,
        timeout: 240_000,
        reuseExistingServer: false,
        stdout: 'ignore',
      },
});
