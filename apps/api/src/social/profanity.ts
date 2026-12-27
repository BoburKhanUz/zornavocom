/**
 * So'kinish filtri (hook). Hozir — sozlamadagi taqiqlangan so'zlar ro'yxati (`comment_blocked_words`), butun so'z
 * bo'yicha, registr/Unicode normallashtirilgan; lotin va kirill yozuvlari alohida so'z sifatida ro'yxatga kiritiladi.
 * Kelajakda tashqi tasniflagich (toxicity score) shu funksiya o'rniga ulanadi — natija `comments.toxicity_score`.
 */
export interface ProfanityResult {
  matched: string[];
  /** 0..1 — mos kelgan so'zlar ulushi asosida taxminiy baho. */
  score: number;
}

const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’`ʻʼ']/g, "'");

export function checkProfanity(text: string, blocked: readonly string[]): ProfanityResult {
  if (!blocked.length) return { matched: [], score: 0 };
  const words = normalize(text).match(/[\p{L}\p{N}']+/gu) ?? [];
  const set = new Set(blocked.map(normalize));
  const matched = [...new Set(words.filter((w) => set.has(w)))];
  return { matched, score: matched.length ? Math.min(1, 0.5 + matched.length * 0.1) : 0 };
}
