import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const sha256Hex = (input: string | Buffer) =>
  createHash('sha256').update(input).digest('hex');

export const hmacSha256Hex = (key: string | Buffer, input: string) =>
  createHmac('sha256', key).update(input).digest('hex');

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Kriptografik tasodifiy N xonali raqamli kod. */
export const randomDigits = (length = 6) => {
  const max = 10 ** length;
  return randomInt(0, max).toString().padStart(length, '0');
};

/** Doimiy vaqtli solishtirish (uzunligi farq qilsa ham vaqt sizib chiqmaydi). */
export function safeEqual(a: string, b: string): boolean {
  const ab = createHash('sha256').update(a).digest();
  const bb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ab, bb) && a.length === b.length;
}
