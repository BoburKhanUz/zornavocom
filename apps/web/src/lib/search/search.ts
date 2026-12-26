import { cyrillicToLatin, normalizeApostrophes } from './translit';

/**
 * Qidiruv kaliti: kichik harf, kirill → lotin, apostroflarsiz, x/h va q/k farqlari yumshatilgan.
 * "Yomg'ir", "Yomgʻir", "ёмғир", "yomgir" — barchasi bir xil kalitga aylanadi.
 */
export function searchKey(input: string): string {
  return cyrillicToLatin(normalizeApostrophes(input.normalize('NFC')))
    .toLowerCase()
    .replace(/[ʻʼ'`]/g, '')
    .replace(/x/g, 'h')
    .replace(/q/g, 'k')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/(.)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Levenshtein masofasi (kichik satrlar uchun). */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    let rowMin = prev[0];
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
      rowMin = Math.min(rowMin, prev[j]!);
    }
    if (rowMin > max) return max + 1;
  }
  return prev[b.length]!;
}

/**
 * Matn so'rovga qanchalik mos: 0 — mos emas, katta qiymat — yaxshiroq.
 * To'liq moslik > so'z boshidan moslik > ichida > 1–2 harf xato (uzun so'zlarda).
 */
export function matchScore(query: string, text: string): number {
  const q = searchKey(query);
  const t = searchKey(text);
  if (!q || !t) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  const words = t.split(' ');
  if (words.some((w) => w.startsWith(q))) return 70;
  if (q.length >= 3 && t.includes(q)) return 50;
  const qWords = q.split(' ');
  let total = 0;
  for (const qw of qWords) {
    let best = 0;
    for (const w of words) {
      if (w.startsWith(qw)) best = Math.max(best, 40);
      else if (qw.length >= 4) {
        const allowed = qw.length >= 7 ? 2 : 1;
        const prefix = w.slice(0, Math.max(qw.length, 1));
        const d = Math.min(editDistance(qw, w, allowed), editDistance(qw, prefix, allowed));
        if (d <= allowed) best = Math.max(best, 30 - d * 8);
      }
    }
    if (best === 0) return 0;
    total += best;
  }
  return Math.round(total / qWords.length);
}

/** Ro'yxatni so'rov bo'yicha saralab qaytaradi. */
export function rankBy<T>(
  items: readonly T[],
  query: string,
  fields: (item: T) => string[],
  boost?: (item: T) => number,
): T[] {
  return items
    .map((item) => {
      const score = Math.max(0, ...fields(item).map((f) => matchScore(query, f)));
      return { item, score: score > 0 ? score + (boost?.(item) ?? 0) : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

/**
 * Yozayotganda oldingi qidiruvlardan takliflar: so'z boshidan mos keladiganlari (lotin/kirill farqsiz). Katalog natijalari
 * allaqachon jonli chiqadi, shuning uchun `GET /search/suggest` chaqirilmaydi — u xuddi shu qidiruvni ikkinchi marta bajaradi.
 */
export function suggestRecent(query: string, recent: readonly string[], limit = 3): string[] {
  const q = searchKey(query);
  if (!q) return [];
  return recent
    .filter((r) => {
      const k = searchKey(r);
      return k !== q && ` ${k}`.includes(` ${q}`);
    })
    .slice(0, limit);
}
