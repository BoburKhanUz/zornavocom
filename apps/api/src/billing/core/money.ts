/**
 * Pul yordamchilari. Ichkarida doim tiyin (BigInt). Provayderlar bilan almashuv:
 * Payme va Uzum — tiyin (butun son), Click va Octo — so'm (2 xonali kasr bilan satr/son).
 */

/** So'm satri/soni ("1000", "1000.5", "1000.50", 1000) → tiyin. Kasr 2 xonadan ko'p bo'lsa yoki noto'g'ri bo'lsa null. */
export function sumToTiyin(value: string | number): bigint | null {
  const s =
    typeof value === 'number' ? (Number.isFinite(value) ? value.toFixed(2) : '') : value.trim();
  const m = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'));
}

/** Tiyin → so'm satri, har doim 2 xona ("25000.00"). */
export function tiyinToSum(minor: bigint): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Tiyin → JSON uchun number (xavfsiz chegarani tekshiradi). */
export function minorToNumber(minor: bigint): number {
  if (minor > BigInt(Number.MAX_SAFE_INTEGER) || minor < -BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('Summa juda katta');
  return Number(minor);
}

/** Butun sonli proporsiya: floor(a * num / den). */
export function prorate(amount: bigint, num: bigint, den: bigint): bigint {
  if (den <= 0n) return 0n;
  if (num <= 0n) return 0n;
  if (num >= den) return amount;
  return (amount * num) / den;
}
