import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * OnlineGroup webhook imzosi: `X-Signature` = HMAC-SHA256(XOM tana, webhook_secret), kichik harfli hex.
 * Prefiks, versiya yoki vaqt tamg'asi yo'q. Imzo faqat xom baytlar ustida tekshiriladi — JSON'ni parse qilib
 * qayta serializatsiya qilish baytlarni o'zgartiradi (probel, kalitlar tartibi) va imzo mos kelmaydi.
 * Solishtirish — `timingSafeEqual` (doimiy vaqt).
 */
export function signWebhookBody(raw: Buffer | string, secret: string): string {
  return createHmac('sha256', secret).update(raw).digest('hex');
}

export function verifyWebhookSignature(
  raw: Buffer | undefined,
  given: string | string[] | undefined,
  secret: string,
): boolean {
  if (!secret || !raw || typeof given !== 'string') return false;
  const sig = given.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(sig)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  const provided = Buffer.from(sig, 'hex');
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
