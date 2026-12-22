import { expect, test } from '@playwright/test';
import { confirmStepUp, login, seed, shot } from './helpers';

/** Sezgir sozlama (platforma ulushi) — to'rt ko'z: A so'raydi, qiymat o'zgarmaydi; B tasdiqlaydi, qiymat qo'llanadi. */
test('sozlama: o\'zgartirish → tasdiq → qo\'llandi', async ({ browser }) => {
  const s = seed();
  const a = await login(browser, s.admins.a);
  await a.goto('/settings');
  await a.getByRole('tab', { name: 'Moliya' }).click();
  const share = a.getByLabel('Platforma ulushi (%)');
  await expect(share).toHaveValue('30');
  await share.fill('35');
  await a.getByRole('button', { name: 'Saqlash' }).first().click();
  await confirmStepUp(a, s.admins.a);
  await expect(a.getByText('Tasdiqlashga yuborildi')).toBeVisible();
  await a.reload();
  await a.getByRole('tab', { name: 'Moliya' }).click();
  await expect(a.getByLabel('Platforma ulushi (%)')).toHaveValue('30');
  await shot(a, 'settings-requested-1440');
  await a.context().close();

  const b = await login(browser, s.admins.b);
  await b.goto('/security/approvals');
  const row = b.getByRole('row').filter({ hasText: 'platform_share_bps' });
  await expect(row).toBeVisible();
  await shot(b, 'approvals-pending-1440');
  await row.getByRole('button', { name: 'Tasdiqlash' }).click();
  await confirmStepUp(b, s.admins.b);
  await expect(b.getByText("So'rov tasdiqlandi")).toBeVisible();
  await b.goto('/settings');
  await b.getByRole('tab', { name: 'Moliya' }).click();
  await expect(b.getByLabel('Platforma ulushi (%)')).toHaveValue('35');
  await b.context().close();

  const m = await login(browser, s.admins.b, { width: 390, height: 844 });
  await m.goto('/security/approvals');
  await expect(m.getByText('platform_share_bps').filter({ visible: true }).first()).toBeVisible();
  await shot(m, 'approvals-390');
  await m.context().close();
});
