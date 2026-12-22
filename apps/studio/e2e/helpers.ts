import { execSync } from 'node:child_process';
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
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US' });
  await ctx.addCookies([{ name: 'zn_locale', value: 'en', domain: 'localhost', path: '/' }]);
  return ctx.newPage();
}

/** Telefon + SMS kod bilan kirish (haqiqiy API, mock SMS). `phone` — 9 raqam. */
export async function login(page: Page, phone: string, mode: 'artist' | 'label') {
  // OTP so'rov cheklovi (1/daq.) — lokal test Redis'ini tozalash buyrug'i (ixtiyoriy).
  if (process.env.STUDIO_E2E_RESET_CMD) execSync(process.env.STUDIO_E2E_RESET_CMD, { stdio: 'ignore' });
  await page.goto(`/login?mode=${mode}`);
  const since = logSize();
  await page.getByPlaceholder('90 123 45 67').fill(phone);
  await page.getByRole('button', { name: 'Get code' }).click();
  const code = await waitOtp(since);
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
}

/** Kvadrat PNG (bir rang) — muqova talabi uchun (≥3000×3000). */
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
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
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
