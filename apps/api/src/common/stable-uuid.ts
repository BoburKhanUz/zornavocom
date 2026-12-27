import { createHash } from 'node:crypto';

/**
 * Deterministik UUID (RFC 9562 v8 formati) — seed'dan SHA-256. Bir xil seed → bir xil id: idempotent
 * yozuvlar uchun (`createMany({ skipDuplicates: true })` qayta bajarishda dublikat yaratmaydi).
 */
export function stableUuid(seed: string): string {
  const h = createHash('sha256').update(seed).digest();
  h[6] = (h[6] & 0x0f) | 0x80; // versiya 8
  h[8] = (h[8] & 0x3f) | 0x80; // RFC variant
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
