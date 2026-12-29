import { execSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, type Browser, type Page } from '@playwright/test';

/** Mock SMS provayderi API logiga yozgan oxirgi 6 xonali kod (faqat lokal e2e). */
export function lastOtpFromLog(sinceBytes: number): string | null {
  const log = process.env.STUDIO_E2E_API_LOG;
  if (!log) throw new Error('STUDIO_E2E_API_LOG kerak');
  const text = readFileSync(log, 'utf8').slice(sinceBytes);
  const m = [...text.matchAll(/\[MOCK SMS\][^\n]*?(\d{6})/g)];
  return m.length ? m[m.length - 1][1] : null;
}
export function logSize(): number {
  return readFileSync(process.env.STUDIO_E2E_API_LOG!, 'utf8').length;
}

export async function waitOtp(since: number): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const c = lastOtpFromLog(since);
    if (c) return c;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('OTP logda topilmadi');
}

export async function newPage(browser: Browser, width = 1440, height = 900): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'en-US',
  });
  await ctx.addCookies([{ name: 'zn_locale', value: 'en', domain: 'localhost', path: '/' }]);
  return ctx.newPage();
}

/** Telefon + SMS kod bilan kirish (haqiqiy API, mock SMS). `phone` — 9 raqam. */
export async function login(page: Page, phone: string, mode: 'artist' | 'label') {
  // OTP so'rov cheklovi (1/daq.) — lokal test Redis'ini tozalash buyrug'i (ixtiyoriy).
  if (process.env.STUDIO_E2E_RESET_CMD)
    execSync(process.env.STUDIO_E2E_RESET_CMD, { stdio: 'ignore' });
  await page.goto(`/login?mode=${mode}`);
  const since = logSize();
  await page.getByPlaceholder('90 123 45 67').fill(phone);
  await page.getByRole('button', { name: 'Get code' }).click();
  const code = await waitOtp(since);
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
}

/**
 * OTP so'rov cheklovini (1/daq.) tozalash — bir testda bir necha SMS (kirish + step-up) uchun. Sessiyalarga tegmaydi:
 * `STUDIO_E2E_OTP_RESET_CMD` (masalan `redis-cli -n 14 --scan --pattern 'rl:otp:*' | xargs -r redis-cli -n 14 del`).
 */
export function resetOtpLimits() {
  if (process.env.STUDIO_E2E_OTP_RESET_CMD)
    execSync(process.env.STUDIO_E2E_OTP_RESET_CMD, { stdio: 'ignore', shell: '/bin/sh' });
}

/**
 * Admin moliya tekshiruvi o'rnini bosadi: kiritilgan to'lov rekvizitlarini `verified` qiladi (API faqat tasdiqlangan
 * rekvizitga to'lov so'rovini qabul qiladi — PAYOUT_ACCOUNT_NOT_VERIFIED). `STUDIO_E2E_VERIFY_PAYOUT_CMD` — masalan
 * `psql "$DATABASE_URL" -c "update payout_accounts set status='verified', verified_at=now() where status='pending_verification'"`.
 */
export function verifyPayoutAccounts() {
  const cmd = process.env.STUDIO_E2E_VERIFY_PAYOUT_CMD;
  if (!cmd) throw new Error('STUDIO_E2E_VERIFY_PAYOUT_CMD berilmagan (e2e/README.md)');
  execSync(cmd, { stdio: 'ignore', shell: '/bin/sh' });
}

/** Step-up oynasi (SMS): kodni mock provayder logidan o'qib tasdiqlaydi. `trigger` — oynani ochadigan amal. */
export async function confirmStepUpSms(page: Page, trigger: () => Promise<void>) {
  resetOtpLimits();
  const since = logSize();
  await trigger();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Confirm it’s you' });
  // Klient yaqinda tasdiqlangan sessiyani eslab qoladi (4 daq.) — oyna ochilmasa, step-up shart emas.
  if (
    !(await dialog.waitFor({ state: 'visible', timeout: 5_000 }).then(
      () => true,
      () => false,
    ))
  )
    return;
  const code = await waitOtp(since);
  await dialog.locator('input[autocomplete="one-time-code"]').fill(code);
  // 6 raqam kiritilishi bilan oyna o'zi yuboradi (onComplete). Tugmani faqat oyna hali ochiq bo'lsa va qisqa kutish bilan bosamiz:
  // aks holda yopilib ketgan tugmani bosish test vaqti tugaguncha osilib qoladi.
  const closed = await dialog.waitFor({ state: 'hidden', timeout: 3_000 }).then(
    () => true,
    () => false,
  );
  if (!closed)
    await dialog
      .getByRole('button', { name: 'Confirm and continue' })
      .click({ timeout: 2_000 })
      .catch(() => undefined);
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 raqam) — autentifikator ilovasi o'rniga (base32 kalit sozlash ekranidan). */
export function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secretBase32.replace(/=+$/, '').toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}

/** Kvadrat PNG (bir rang) — muqova talabi uchun (≥ COVER_MIN_SIZE). */
export function writePng(path: string, size: number) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x++) row.set([250, 204, 21], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

/** 2 soniyalik sokin WAV (16-bit mono 44.1 kHz). */
export function writeWav(path: string, seconds = 2) {
  const rate = 44100;
  const data = Buffer.alloc(rate * 2 * seconds);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}
