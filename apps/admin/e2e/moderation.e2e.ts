/**
 * Haqiqiy lokal API bilan: xodim birinchi kirishi (email + parol → enrolment tokeni bilan TOTP sozlash → zaxira kodlar
 * → 2FA tasdiqlash) va moderatsiya navbatida relizni tasdiqlash (5 soniyalik "qaytarish" oynasidan keyin API'ga ketadi).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { authenticator } from 'otplib';
import { API_URL } from './env.mjs';
import { STATE_FILE } from './global-setup';

interface State {
  moderator: { userId: string; email: string; password: string };
  albumId: string;
  albumTitle: string;
  itemId: string;
  enrolmentToken: string;
}
const state = (): State => JSON.parse(readFileSync(STATE_FILE, 'utf8'));
const totpAt = (secret: string, offsetSec: number) =>
  authenticator.clone({ epoch: Date.now() + offsetSec * 1000 }).generate(secret);
const SHOTS = process.env.PW_SHOTS_DIR;

async function typeOtp(page: Page, code: string) {
  await page.getByRole('group').locator('input').first().click();
  await page.keyboard.type(code, { delay: 30 });
}

test('xodim: enrolment tokeni bilan 2FA → moderatsiyada tasdiqlash', async ({ page }) => {
  const s = state();
  await page.goto('/login');
  await page.getByLabel('Email').fill(s.moderator.email);
  await page.locator('input[type="password"]').fill(s.moderator.password);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/login-${page.viewportSize()!.width}.png` });
  await page.getByRole('button', { name: 'Kirish' }).click();

  // 2FA bosqichi → birinchi kirish: enrolment
  await page.getByRole('button', { name: /2FA ni sozlash/ }).click();
  await page.getByLabel('Enrolment tokeni').fill(s.enrolmentToken);
  await page.getByRole('button', { name: 'Davom etish' }).click();
  const secretInput = page.getByLabel(/kalitni qo'lda kiriting/);
  await expect(secretInput).toHaveValue(/[A-Z2-7]{16,}/);
  const secret = await secretInput.inputValue();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/enrol-${page.viewportSize()!.width}.png` });
  await typeOtp(page, totpAt(secret, -30));
  await expect(page.getByText('Zaxira kodlarni saqlang')).toBeVisible();
  await page.getByRole('button', { name: 'Davom etish' }).click();
  await expect(page.getByText('2FA yoqildi')).toBeVisible();
  await typeOtp(page, totpAt(secret, 0));
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));

  // Moderatsiya navbati
  await page.goto('/moderation');
  await expect(page.getByText(s.albumTitle).first()).toBeVisible();
  if (SHOTS)
    await page.screenshot({
      path: `${SHOTS}/moderation-${page.viewportSize()!.width}.png`,
      fullPage: true,
    });
  await page.getByText(s.albumTitle).first().click();
  await page
    .getByRole('button', { name: /^Tasdiqlash/ })
    .first()
    .click();
  await expect(page.getByText('Tasdiqlandi').first()).toBeVisible();

  // Undo oynasi (5 s) tugagach API reliz holatini o'zgartiradi
  await expect
    .poll(
      async () => {
        const r = await page.request.get(`${API_URL}/admin/moderation/items/${s.itemId}`, {
          headers: { 'X-Auth-Transport': 'cookie' },
        });
        return r.ok() ? ((await r.json()) as { status: string }).status : `http-${r.status()}`;
      },
      { timeout: 20_000, intervals: [1000] },
    )
    .toBe('approved');
  const album = await page.request.get(
    `${API_URL}/admin/catalog/albums?q=${encodeURIComponent(s.albumTitle)}`,
    { headers: { 'X-Auth-Transport': 'cookie' } },
  );
  expect(((await album.json()) as { status: string }[])[0]?.status).toMatch(/published|scheduled/);

  // Vizual tekshiruv uchun skrinshotlar (moderator ruxsat bergan bo'limlar)
  if (SHOTS) {
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (const route of [
        '/moderation',
        '/catalog',
        '/users',
        '/support',
        '/fraud',
        '/copyright',
      ]) {
        await page.goto(route);
        await page.waitForLoadState('networkidle');
        await page.screenshot({ path: `${SHOTS}/${route.slice(1)}-${w}.png`, fullPage: w > 400 });
      }
    }
  }
});
