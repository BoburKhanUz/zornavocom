import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, type Browser, type Page } from '@playwright/test';

export interface SeedAdmin {
  email: string;
  password: string;
  secret: string;
  userId: string;
}
export interface SeedState {
  admins: { a: SeedAdmin; b: SeedAdmin };
  month: string;
}

export function seed(): SeedState {
  const file = process.env.UI_E2E_STATE;
  if (!file)
    throw new Error(
      "UI_E2E_STATE muhit o'zgaruvchisi kerak (apps/api/test/ui-e2e-server.ts natijasi)",
    );
  return JSON.parse(readFileSync(file, 'utf8')) as SeedState;
}

/** RFC 6238 TOTP (SHA-1, 6 raqam, 30 s) — otplib'ga bog'lanmaslik uchun. */
export function totp(secretB32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secretB32.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * API TOTP qadamini qayta ishlatishni rad etadi (replay himoyasi). Oxirgi ishlatilgan qadam fayllar va workerlar
 * orasida saqlanadi (`<UI_E2E_STATE>.totp.json`); kerak bo'lsa keyingi 30 s oynani kutamiz.
 */
export async function freshTotp(secret: string): Promise<string> {
  const file = `${process.env.UI_E2E_STATE ?? '/tmp/ui-e2e'}.totp.json`;
  const read = (): Record<string, number> =>
    existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>) : {};
  let step = Math.floor(Date.now() / 30_000);
  while ((read()[secret] ?? -1) >= step) {
    await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 250));
    step = Math.floor(Date.now() / 30_000);
  }
  writeFileSync(file, JSON.stringify({ ...read(), [secret]: step }));
  return totp(secret, step * 30_000 + 1);
}

/** Yangi kontekstda kirish: email + parol → TOTP. */
export async function login(
  browser: Browser,
  admin: SeedAdmin,
  viewport = { width: 1440, height: 900 },
): Promise<Page> {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'uz-UZ' });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(admin.email);
  await page.locator('input[type="password"]').fill(admin.password);
  await page.locator('button[type="submit"]').click();
  const otp = page.locator('input[autocomplete="one-time-code"]');
  await expect(otp).toBeVisible();
  await otp.fill(await freshTotp(admin.secret));
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return page;
}

export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.E2E_SHOTS_DIR;
  if (!dir) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/** Muhim amal oldidan step-up oynasi (TOTP; faqat `admin_step_up_enabled` yoqilganda) — chiqsa, yangi kod bilan tasdiqlaydi. */
export async function confirmStepUp(page: Page, admin: SeedAdmin): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Shaxsingizni tasdiqlang' });
  const shown = await dialog.waitFor({ state: 'visible', timeout: 3000 }).then(
    () => true,
    () => false,
  );
  if (!shown) return;
  await dialog.locator('input[autocomplete="one-time-code"]').fill(await freshTotp(admin.secret));
  await expect(dialog).toBeHidden();
}
