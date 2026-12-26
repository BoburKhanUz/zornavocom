/**
 * Qidiruv yordamchilari: lotin ↔ kirill farqiga va kichik xatolarga chidamli moslash.
 * Mock rejimda ishlatiladi; real API'da Meilisearch xuddi shu normalizatsiyani sinonimlar bilan qiladi.
 */

const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ғ: "g'",
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  қ: 'q',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ў: "o'",
  ф: 'f',
  х: 'x',
  ҳ: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: "'",
  ь: '',
  ы: 'i',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

const APOSTROPHES = /[ʻʼ’‘`´']/g;

/** Kirill harflarini o'zbek lotin yozuviga o'giradi (katta-kichik harf saqlanmaydi). */
export function cyrillicToLatin(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) out += CYR_TO_LAT[ch] ?? ch;
  return out;
}

/**
 * Taqqoslash uchun kanonik shakl: kichik harf, kirill → lotin, apostroflar olib tashlanadi,
 * diakritika tozalanadi, so'z boshidagi "ye" → "e" (Ербол/Yerbol), "x"/"h" farqi yumshatiladi.
 */
export function normalizeForSearch(input: string): string {
  // Avval translit: NFKD 'ё'/'й' ni 'е'/'и' + diakritikaga ajratib yuboradi.
  return cyrillicToLatin(input.normalize('NFC'))
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(APOSTROPHES, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bye/g, 'e')
    .replace(/h/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

function allowedTypos(len: number): number {
  if (len >= 7) return 2;
  if (len >= 4) return 1;
  return 0;
}

/** Bitta so'rov tokeni va matn tokeni moslik bahosi (0 — mos emas). */
function tokenScore(q: string, t: string): number {
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.includes(q)) return 50;
  const typos = allowedTypos(q.length);
  if (typos === 0) return 0;
  // To'liq so'z bilan va xuddi shu uzunlikdagi prefiks bilan solishtiramiz ("malikom" ~ "malikam").
  const whole = levenshtein(q, t, typos);
  if (whole <= typos) return 40 - whole * 10;
  if (t.length > q.length) {
    const prefix = levenshtein(q, t.slice(0, q.length), typos);
    if (prefix <= typos) return 30 - prefix * 10;
  }
  return 0;
}

/** Matn so'rovga mosligini baholaydi. Har bir so'rov tokeni qaysidir tokenga mos kelishi shart. */
export function matchScore(query: string, text: string): number {
  const q = normalizeForSearch(query).split(' ').filter(Boolean);
  if (q.length === 0) return 0;
  const tokens = normalizeForSearch(text).split(' ').filter(Boolean);
  const joined = tokens.join('');
  let total = 0;
  for (const qt of q) {
    let best = 0;
    for (const t of tokens) best = Math.max(best, tokenScore(qt, t));
    // "shohruhxon" ↔ "shoh ruhxon" kabi bo'shliqsiz yozuvlar
    if (best === 0 && joined.includes(qt)) best = 45;
    if (best === 0) return 0;
    total += best;
  }
  return total / q.length;
}

/** Elementlarni so'rov bo'yicha filtrlab, moslik darajasiga qarab saralaydi. */
export function searchItems<T>(
  items: readonly T[],
  query: string,
  fields: (item: T) => string[],
): T[] {
  if (!normalizeForSearch(query)) return [];
  return items
    .map((item) => ({ item, score: Math.max(0, ...fields(item).map((f) => matchScore(query, f))) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item);
}

/**
 * Yozayotganda oldingi qidiruvlardan takliflar: so'z boshidan mos keladiganlari (lotin/kirill farqsiz). Katalog natijalari
 * allaqachon jonli chiqadi, shuning uchun `GET /search/suggest` chaqirilmaydi — u xuddi shu qidiruvni ikkinchi marta bajaradi.
 */
export function suggestRecent(query: string, recent: readonly string[], limit = 3): string[] {
  const q = normalizeForSearch(query);
  if (!q) return [];
  return recent
    .filter((r) => {
      const k = normalizeForSearch(r);
      return k !== q && ` ${k}`.includes(` ${q}`);
    })
    .slice(0, limit);
}
