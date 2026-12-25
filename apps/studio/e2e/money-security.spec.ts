import { expect, test } from '@playwright/test';
import {
  confirmStepUpSms,
  login,
  logSize,
  newPage,
  resetOtpLimits,
  totp,
  verifyPayoutAccounts,
  waitOtp,
} from './helpers';

/**
 * W21: haqiqiy API bilan — shartnomani SMS kod bilan imzolash, 2FA (TOTP) yoqish, to'lov rekvizitlarini kiritish
 * (step-up SMS) va chiqarib olish so'rovi. Urug': apps/api/test/studio-browser-seed.ts (har test — alohida artist).
 */
const PHONE = { contract: '901110004', totp: '901110005', payout: '901110006' };

test('shartnoma: oxirigacha oʻqish → rozilik belgisi → SMS kod → imzolandi', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await login(page, PHONE.contract, 'artist');
  await page.goto('/contracts');
  await expect(page.getByRole('heading', { name: 'Awaiting signature' })).toBeVisible();
  const pending = page.getByRole('region', { name: 'Awaiting signature' });
  await expect(
    pending.getByRole('heading', { name: /Distribution agreement|Tarqatish shartnomasi/ }),
  ).toBeVisible();

  // Rozilik belgisisiz kod yuborib bo'lmaydi.
  const send = page.getByRole('button', { name: 'Send SMS code' });
  await expect(send).toBeDisabled();
  // Matnni oxirigacha aylantirish (qisqa matn — darhol "o'qilgan").
  await page
    .getByLabel(/Distribution agreement|Tarqatish shartnomasi/)
    .first()
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.getByRole('checkbox').first().check();
  await expect(send).toBeEnabled();

  resetOtpLimits();
  const since = logSize();
  await send.click();
  await expect(page.getByText(/A 6-digit code was sent to/)).toBeVisible();
  const code = await waitOtp(since);
  // Avval noto'g'ri kod — xato ko'rsatiladi, imzo yo'q.
  const wrong = code === '000000' ? '111111' : '000000';
  await page.locator('input[autocomplete="one-time-code"]').fill(wrong);
  await expect(
    page.getByRole('alert').filter({ hasText: /Invalid or expired code/ }),
  ).toBeVisible();
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  await expect(page.getByText('Contract signed')).toBeVisible({ timeout: 20_000 });

  await expect(page.getByRole('heading', { name: 'Signed contracts' })).toBeVisible();
  await expect(page.getByText('No contracts to sign')).toBeVisible();
  await expect(page.getByText(/Text hash/).first()).toBeVisible();
  await page.context().close();
});

test('2FA: yoqish → kalit boʻyicha TOTP kod → zaxira kodlar; keyingi kirishda TOTP soʻraladi', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await login(page, PHONE.totp, 'artist');
  await page.goto('/settings');
  const card = page.locator('div').filter({ hasText: 'Two-factor authentication (2FA)' }).last();
  await expect(page.getByText('Off').first()).toBeVisible();
  await page.getByRole('button', { name: 'Turn on' }).first().click();

  const secret = (
    await page
      .locator('code')
      .filter({ hasText: /^[A-Z2-7]{16,}$/ })
      .first()
      .innerText()
  ).trim();
  expect(secret).toMatch(/^[A-Z2-7]+$/);
  await expect(page.getByAltText('QR')).toBeVisible();
  // Noto'g'ri kod — rad etiladi.
  await page.locator('input[autocomplete="one-time-code"]').fill('000000');
  await page.getByRole('button', { name: 'Turn on' }).first().click();
  await expect(page.getByText(/Wrong code|Invalid|expired/i).first()).toBeVisible();
  await page.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).first().click();

  await expect(page.getByText('2FA turned on')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Backup codes')).toBeVisible();
  const backup = page.locator('ul li').filter({ hasText: /^[A-Za-z0-9-]{6,}$/ });
  expect(await backup.count()).toBeGreaterThanOrEqual(8);
  await expect(card.getByText('On').first()).toBeVisible();
  await page.context().close();

  // Keyingi kirish: SMS koddan keyin TOTP talab qilinadi (MFA_REQUIRED).
  const again = await newPage(browser);
  await again.goto('/login?mode=artist');
  resetOtpLimits();
  const since = logSize();
  await again.getByPlaceholder('90 123 45 67').fill(PHONE.totp);
  await again.getByRole('button', { name: 'Get code' }).click();
  await again.locator('input[autocomplete="one-time-code"]').fill(await waitOtp(since));
  // Ikkinchi bosqich: TOTP (kabinetga 2FA'siz kirilmaydi).
  const mfa = again.getByTestId('mfa-step');
  await expect(mfa.getByText('Two-step verification')).toBeVisible({ timeout: 20_000 });
  await mfa.getByLabel('App code or backup code').fill('000000');
  await mfa.getByRole('button', { name: 'Verify' }).click();
  await expect(mfa.getByText('Wrong code. Enter a fresh code from the app')).toBeVisible();
  // Yangi 30 soniyalik oynada (yoqishda ishlatilgan kod qayta qabul qilinmasligi mumkin).
  await new Promise((r) => setTimeout(r, 1000 * (31 - (Math.floor(Date.now() / 1000) % 30))));
  await mfa.getByLabel('App code or backup code').fill(totp(secret));
  await mfa.getByRole('button', { name: 'Verify' }).click();
  await expect(again).not.toHaveURL(/\/login/, { timeout: 20_000 });
  await again.context().close();
});

test('rekvizitlar (step-up SMS) → chiqarib olish soʻrovi: minimal summa tekshiruvi va muvaffaqiyatli soʻrov', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await login(page, PHONE.payout, 'artist');

  // 1) Rekvizitlar: noto'g'ri qiymatlar — tarjima qilingan xato kodlari; keyin to'g'ri — "Under review".
  await page.goto('/settings?tab=payout');
  await page
    .getByRole('tab', { name: 'Payout details' })
    .click()
    .catch(() => undefined);
  await expect(page.getByText('No payout details yet')).toBeVisible();
  await confirmStepUpSms(page, () =>
    page
      .getByRole('button', { name: /Add details|Change/ })
      .first()
      .click(),
  );
  await page.getByLabel('Account holder').fill('Dilnoza Karimova');
  await page.getByLabel('Bank name').fill('Kapitalbank');
  await page.getByLabel('Account or card number').fill('1234');
  await page.getByLabel(/MFO/).fill('12');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByText('Enter a 20-digit account number or a 16-digit card number'),
  ).toBeVisible();
  await expect(page.getByText('Bank code (MFO) must be 5 digits')).toBeVisible();
  await page.getByLabel('Account or card number').fill('20208000900123456789');
  await page.getByLabel(/MFO/).fill('01158');
  // onBlur validatsiyasi xato matnlarini olib tashlaydi va tugma siljiydi — avval blur, keyin bosish (mousedown/up bitta joyda).
  await page.getByLabel(/MFO/).blur();
  await expect(page.getByText('Bank code (MFO) must be 5 digits')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Payout details saved')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Under review')).toBeVisible();
  await expect(page.getByText(/6789/)).toBeVisible();
  await expect(page.getByText('20208000900123456789')).toHaveCount(0);

  // 2) Rekvizit tekshirilmaguncha so'rov yuborib bo'lmaydi: sabab va rekvizitlar sahifasiga CTA (payoutBlock).
  await page.goto('/revenue');
  const card = page.getByTestId('payout-card');
  await expect(card.getByText(/Available: 500[\s ,.]?000/)).toBeVisible();
  const block = card.getByTestId('payout-block');
  await expect(block).toHaveAttribute('data-reason', 'accountPending');
  await expect(block.getByText('Your payout details are being verified')).toBeVisible();
  await expect(block.getByRole('link', { name: 'View payout details' })).toHaveAttribute(
    'href',
    '/settings?tab=payout',
  );
  await expect(card.getByLabel('Amount')).toHaveCount(0);

  // 3) Admin rekvizitni tasdiqladi → chiqarib olish: balans (urug' — 500 000) va minimal summa (settings) API'dan.
  verifyPayoutAccounts();
  await page.reload();
  await expect(card.getByText(/Available: 500[\s ,.]?000/)).toBeVisible();
  await expect(card.getByTestId('payout-block')).toHaveCount(0);
  await card.getByLabel('Amount').fill('50000');
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByText(/Minimum amount: 100[\s ,.]?000/)).toBeVisible();

  await card.getByLabel('Amount').fill('200000');
  await confirmStepUpSms(page, () => card.getByRole('button', { name: 'Send request' }).click());
  await expect(page.getByText('Payout request sent')).toBeVisible({ timeout: 20_000 });
  await expect(card.getByTestId('payout-requests').getByText(/200[\s ,.]?000/)).toBeVisible();
  await expect(card.getByText(/Available: 300[\s ,.]?000/)).toBeVisible();
  await page.context().close();
});
