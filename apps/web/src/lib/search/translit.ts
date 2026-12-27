/**
 * O'zbek lotin ↔ kirill transliteratsiyasi.
 * Qidiruv (lotin va kirillda yozilgan so'rovlarni moslash) va kirill tarjimalarini tayyorlash uchun.
 */

/** Turli apostroflarni (', `, ‘, ’, ʻ, ʼ) yagona ko'rinishga keltiradi: oʻ/gʻ uchun ʻ, qolganlari ʼ. */
export function normalizeApostrophes(input: string): string {
  return input.replace(/([OoGg])['`‘’ʻʼ´]/g, '$1ʻ').replace(/['`‘’´]/g, 'ʼ');
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'x',
  ц: 's',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: 'ʼ',
  ы: 'i',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  ў: 'oʻ',
  қ: 'q',
  ғ: 'gʻ',
  ҳ: 'h',
};

/** Kirill → lotin (o'zbek qoidalari, rus harflari ham yaqin moslanadi). */
export function cyrillicToLatin(input: string): string {
  let out = '';
  const chars = [...input];
  chars.forEach((ch, i) => {
    const lower = ch.toLowerCase();
    let lat = CYR_TO_LAT[lower];
    if (lat === undefined) {
      out += ch;
      return;
    }
    // "е" so'z boshida yoki unlidan keyin "ye" bo'ladi
    if (lower === 'е') {
      const prev = chars[i - 1]?.toLowerCase() ?? '';
      if (!prev || /[\s\-аоуиэеёюяўъь]/.test(prev)) lat = 'ye';
    }
    if (ch !== lower && lat.length > 0) {
      const nextIsUpper = chars[i + 1] && chars[i + 1] !== chars[i + 1]!.toLowerCase();
      lat = nextIsUpper ? lat.toUpperCase() : lat[0]!.toUpperCase() + lat.slice(1);
    }
    out += lat;
  });
  return out;
}

const LAT_DIGRAPHS: Array<[RegExp, string]> = [
  [/oʻ/g, 'ў'],
  [/gʻ/g, 'ғ'],
  [/sh/g, 'ш'],
  [/ch/g, 'ч'],
  [/yo/g, 'ё'],
  [/yu/g, 'ю'],
  [/ya/g, 'я'],
  [/ye/g, 'е'],
];

const LAT_TO_CYR: Record<string, string> = {
  a: 'а',
  b: 'б',
  d: 'д',
  e: 'е',
  f: 'ф',
  g: 'г',
  h: 'ҳ',
  i: 'и',
  j: 'ж',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'қ',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  x: 'х',
  y: 'й',
  z: 'з',
  ʼ: 'ъ',
};

/** Bitta so'zni lotindan kirillga o'giradi (katta-kichik harflarni saqlaydi). */
function wordToCyrillic(word: string): string {
  if (!word) return word;
  const isUpper = word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word);
  const isCap = !isUpper && /^[A-Z]/.test(word);
  let w = word.toLowerCase();
  // So'z boshidagi "e" → "э"
  w = w.replace(/^e/, 'э');
  for (const [re, rep] of LAT_DIGRAPHS) w = w.replace(re, rep);
  // unlidan keyingi "e" → "э" emas, "е" qoladi (o'zbek imlosida shunday)
  w = [...w].map((c) => LAT_TO_CYR[c] ?? c).join('');
  if (isUpper) return w.toUpperCase();
  if (isCap) return w[0]!.toUpperCase() + w.slice(1);
  return w;
}

/** Lotin → kirill. `{placeholder}` va ICU qismlarini o'zgartirmaydi. */
export function latinToCyrillic(input: string, keep: readonly string[] = []): string {
  const text = normalizeApostrophes(input);
  // {…} bloklarini va saqlanadigan so'zlarni himoya qilamiz
  return text.replace(
    /(\{[^{}]*\})|([A-Za-zʻʼ]+)/g,
    (m, brace: string | undefined, word: string | undefined) => {
      if (brace) return brace;
      if (word && keep.includes(word)) return word;
      return wordToCyrillic(m);
    },
  );
}
