/**
 * Pleylist tartibi uchun fractional indexing (`playlist_tracks.rank`, `COLLATE "C"`).
 * Alifbo base62 ASCII tartibida (0-9 < A-Z < a-z), shuning uchun satrlarni oddiy taqqoslash = tartib.
 *
 * - Asosiy kalitlar — 6 belgili butun son (62^6 ≈ 5.7e10). Oxiriga qo'shish: oxirgi + STEP; boshiga: birinchi − STEP.
 * - Ikki element orasiga: `between(a, b)` — satr o'rtasi (kerak bo'lsa uzunroq kalit); boshqa qatorlar o'zgarmaydi.
 * - Kalit `MAX_RANK_LENGTH` dan uzayib ketsa — pleylist qayta muvozanatlanadi (`evenRanks`).
 */
export const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;
export const KEY_WIDTH = 6;
export const KEY_SPACE = BASE ** KEY_WIDTH;
export const STEP = 2 ** 20;
export const MAX_RANK_LENGTH = 48;

const digit = (c: string): number => {
  const d = DIGITS.indexOf(c);
  if (d < 0) throw new Error(`lexorank: noto'g'ri belgi ${c}`);
  return d;
};

export function toKey(n: number): string {
  if (!Number.isInteger(n) || n <= 0 || n >= KEY_SPACE)
    throw new RangeError('lexorank: diapazondan tashqari');
  let s = '';
  for (let i = 0; i < KEY_WIDTH; i++) {
    s = DIGITS[n % BASE] + s;
    n = Math.floor(n / BASE);
  }
  return s;
}

/** Aynan 6 belgili kalit bo'lsa uning qiymati, aks holda null. */
export function fromKey(s: string): number | null {
  if (s.length !== KEY_WIDTH) return null;
  let n = 0;
  for (const c of s) n = n * BASE + digit(c);
  return n;
}

/** a < natija < b (null — chegarasiz). a va b '0' bilan tugamasligi kerak (bu funksiya shunday kalit bermaydi). */
export function between(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) throw new Error("lexorank: a < b bo'lishi kerak");
  let res = '';
  let upper: string | null = b;
  for (let i = 0; ; i++) {
    const ca = a !== null && i < a.length ? digit(a[i]) : 0;
    const cb = upper !== null ? (i < upper.length ? digit(upper[i]) : 0) : BASE;
    if (ca === cb) {
      res += DIGITS[ca];
      continue;
    }
    const mid = Math.floor((ca + cb) / 2);
    if (mid > ca) return res + DIGITS[mid];
    // cb = ca + 1: shu xonani olib, yuqori chegarasiz davom etamiz
    res += DIGITS[ca];
    upper = null;
  }
}

/** `prev` dan keyin (`next` gacha, null — oxiri) `count` ta o'sib boruvchi kalit. */
export function ranksBetween(prev: string | null, next: string | null, count: number): string[] {
  const out: string[] = [];
  const p = prev === null ? 0 : fromKey(prev);
  const n = next === null ? KEY_SPACE : fromKey(next);
  // Ikkala chegara oddiy 6 belgili kalit bo'lsa va oraliq yetarli — teng qadamlar bilan.
  if (p !== null && n !== null && n - p > count) {
    const step =
      next === null
        ? Math.min(STEP, Math.floor((n - p - 1) / (count + 1)))
        : Math.floor((n - p) / (count + 1));
    if (step >= 1) {
      for (let i = 1; i <= count; i++) out.push(toKey(p + step * i));
      return out;
    }
  }
  let a = prev;
  for (let i = 0; i < count; i++) {
    a = between(a, next);
    out.push(a);
  }
  return out;
}

/** Qayta muvozanatlash: n ta element uchun teng taqsimlangan 6 belgili kalitlar. */
export function evenRanks(n: number): string[] {
  const step = Math.max(1, Math.min(STEP, Math.floor((KEY_SPACE - 1) / (n + 1))));
  return Array.from({ length: n }, (_, i) => toKey(step * (i + 1)));
}

export const needsRebalance = (ranks: string[]): boolean =>
  ranks.some((r) => r.length > MAX_RANK_LENGTH);
