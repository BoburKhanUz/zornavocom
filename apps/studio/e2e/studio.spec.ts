import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { login, newPage, writePng, writeWav } from './helpers';

/**
 * Haqiqiy API bilan: artist kiradi (SMS mock), reliz yaratadi, audio yuklaydi (presigned PUT → S3),
 * yuboradi; leybl artistni taklif qiladi, artist qabul qiladi. Urug': apps/api/test/studio-browser-seed.ts.
 */
const FIX = join(process.cwd(), 'test-results', 'fixtures');
const ACCEPTED_TOAST = 'Invitation accepted';
const PHONE = { artist: '901110001', labelOwner: '901110002', newArtist: '901110003' };

test.beforeAll(() => {
  mkdirSync(FIX, { recursive: true });
  writePng(join(FIX, 'cover.png'), 3000);
  writeWav(join(FIX, 'Bahor kuyi.wav'));
});

test('artist: kirish → reliz → audio yuklash → moderatsiyaga yuborish', async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, PHONE.artist, 'artist');
  await page.goto('/releases/new');
  await page
    .getByRole('heading', { name: 'New release' })
    .or(page.getByText('Release type'))
    .first()
    .waitFor();
  const restore = page.getByRole('button', { name: /Start over|Start fresh/i });
  if (await restore.isVisible().catch(() => false)) await restore.click();

  // 0: tur (nashriyotchi — mustaqil, standart)
  await page
    .getByRole('button', { name: /^Single/ })
    .or(page.getByRole('radio', { name: /^Single/ }))
    .first()
    .click();
  await page.getByRole('button', { name: 'Continue' }).first().click();
  // 1: ma'lumotlar
  await page.getByLabel('Release title').fill('Bahor kuylari');
  await page.getByRole('combobox').nth(0).click();
  await page.getByRole('option', { name: 'Pop' }).click();
  await page.getByRole('combobox').nth(2).click();
  await page.getByRole('option', { name: 'Uzbek' }).click();
  await page.getByRole('button', { name: 'Continue' }).first().click();
  // 2: muqova
  await page.locator('input[type="file"]').first().setInputFiles(join(FIX, 'cover.png'));
  await expect(page.getByText(/meets requirements/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('progressbar')).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Continue' }).first().click();
  // 3: audio
  await page.locator('input[type="file"]').first().setInputFiles(join(FIX, 'Bahor kuyi.wav'));
  await expect(page.getByLabel('Track title').first()).toHaveValue('Bahor kuyi');
  await expect(page.getByRole('progressbar')).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Continue' }).first().click();
  // 4: mualliflar (performer — artist nomi bilan to'ldirilgan), 5: sana (darhol)
  await page.getByRole('button', { name: 'Continue' }).first().click();
  await page.getByRole('button', { name: 'Continue' }).first().click();
  // 6: ko'rib chiqish
  await page.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Submit for review' }).first().click();
  await expect(page.getByText('Release submitted for review')).toBeVisible({ timeout: 30_000 });

  await page.goto('/releases');
  await expect(page.getByText('Bahor kuylari').first()).toBeVisible();
  await page.context().close();
});

test('leybl: artistni SMS orqali taklif qiladi → artist qabul qiladi', async ({ browser }) => {
  const label = await newPage(browser);
  await login(label, PHONE.labelOwner, 'label');
  await label.goto('/roster');
  await label.getByRole('button', { name: 'Invite artist' }).first().click();
  const dialog = label.getByRole('dialog');
  await dialog.getByPlaceholder('90 123 45 67').fill(PHONE.newArtist);
  await dialog.getByRole('button', { name: 'Invite artist' }).click();
  await expect(label.getByText('Invitation sent')).toBeVisible();
  await label.context().close();

  const artist = await newPage(browser);
  await login(artist, PHONE.newArtist, 'artist');
  await artist.goto('/invitations');
  await expect(artist.getByText('Sado Records').first()).toBeVisible();
  await artist.getByRole('button', { name: 'Accept' }).first().click();
  // Tasdiqlash oynasi
  await artist
    .getByRole('alertdialog')
    .or(artist.getByRole('dialog'))
    .getByRole('button', { name: 'Accept' })
    .click();
  await expect(artist.getByText(ACCEPTED_TOAST)).toBeVisible();
  await artist.context().close();
});
