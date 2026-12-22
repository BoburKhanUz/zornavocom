import { expect, test } from '@playwright/test';
import { login, seed, shot } from './helpers';

/**
 * Royalti: hisob (preview: egalar va treklar) → tasdiq so'rovi → so'rovchi o'zi tasdiqlay olmaydi (to'rt ko'z) →
 * ikkinchi admin tasdiqlaydi → davr "tasdiqlangan".
 */
test('royalti run: preview → to\'rt ko\'z tasdiq', async ({ browser }) => {
  const s = seed();
  const a = await login(browser, s.admins.a);
  await a.goto('/royalties');
  await expect(a.getByRole('heading', { name: 'Royalti', exact: true })).toBeVisible();
  await a.getByRole('button', { name: 'Hisoblashni boshlash' }).click();
  await expect(a.getByText('Hisob tayyor — natijani tekshiring')).toBeVisible();
  // Preview: egalar jadvali va treklar.
  await expect(a.getByRole('cell', { name: /Shahzoda/ })).toBeVisible();
  await expect(a.getByRole('cell', { name: /Tarona Records/ })).toBeVisible();
  await expect(a.getByText('Sog‘inch')).toBeVisible();
  await a.getByRole('button', { name: 'Qayta tekshirish' }).click();
  await expect(a.getByText(/deterministik/)).toBeVisible();
  await shot(a, 'royalty-preview-1440');

  await a.getByRole('button', { name: "Tasdiq so'rash" }).click();
  await expect(a.getByText("Tasdiq so'rovi yuborildi")).toBeVisible();
  await expect(a.getByRole('status').filter({ hasText: "O'zingiz yaratgan so'rovni tasdiqlay olmaysiz" })).toBeVisible();
  await expect(a.getByRole('button', { name: 'Tasdiqlash', exact: true })).toBeDisabled();
  await shot(a, 'royalty-awaiting-1440');
  await a.context().close();

  const b = await login(browser, s.admins.b);
  await b.goto('/royalties');
  await expect(b.getByRole('status').filter({ hasText: "Ikkinchi admin tasdig'i kerak" })).toBeVisible();
  await b.getByRole('button', { name: 'Tasdiqlash', exact: true }).click();
  await expect(b.getByText('Royalti tasdiqlandi').first()).toBeVisible();
  await expect(b.getByRole('button', { name: 'Hisoblashni boshlash' })).toHaveCount(0);
  await expect(b.getByRole('button', { name: "To'lov paketini so'rash" })).toBeEnabled();
  await shot(b, 'royalty-approved-1440');
  await b.context().close();

  const m = await login(browser, s.admins.b, { width: 390, height: 844 });
  await m.goto('/royalties');
  await expect(m.getByRole('cell', { name: /Shahzoda/ })).toBeVisible();
  await shot(m, 'royalty-approved-390');
  await m.context().close();
});
