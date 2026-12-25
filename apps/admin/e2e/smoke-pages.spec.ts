import { expect, test } from '@playwright/test';
import { login, seed, shot } from './helpers';

/** W5 sahifalari real API bilan ochiladi: sarlavha bor, xato holati (role=alert + ErrorState) yo'q. 1440 va 390 skrinshotlar. */
const PAGES = [
  '/',
  '/analytics',
  '/finance',
  '/plans',
  '/payments',
  '/ads',
  '/notifications',
  '/ops/health',
  '/ops/flags',
  '/settings',
  '/security/admins',
  '/security/roles',
  '/security/ip',
  '/security/logins',
  '/audit',
];

for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`sahifalar ochiladi (${w}px)`, async ({ browser }) => {
    test.setTimeout(240_000);
    const s = seed();
    const page = await login(browser, w === 1440 ? s.admins.a : s.admins.b, {
      width: w,
      height: h,
    });
    const errors: string[] = [];
    let current = '';
    page.on('pageerror', (e) => errors.push(`${current}: ${e.message}`));
    for (const path of PAGES) {
      current = path;
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[role="alert"]').filter({ has: page.locator('h3') })).toHaveCount(
        0,
      );
      // Gorizontal siljish bo'lmasligi kerak (mobil).
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${path}: gorizontal overflow`).toBeLessThanOrEqual(1);
      await shot(page, `page${path === '/' ? '-dashboard' : path.replaceAll('/', '-')}-${w}`);
    }
    expect(errors).toEqual([]);
    await page.context().close();
  });
}
