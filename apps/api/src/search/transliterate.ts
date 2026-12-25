/**
 * O'zbek lotin ⇄ kirill transliteratsiyasi va qidiruv uchun normallashtirish.
 *
 * Indeksda har bir nom bir necha shaklda saqlanadi (`searchForms`): asl, lotin (normallashgan), kirill va
 * tutuq belgisiz lotin ("o'zbek" → "ozbek"). So'rov esa lotin normallashgan shaklga keltiriladi
 * (`normalizeQuery`) — shu bilan "Ўзбек", "o‘zbek", "oʻzbek", "o'zbek" va "ozbek" bir xil topiladi.
 */

/** Tutuq/oʻ belgisining barcha variantlari → ASCII apostrof. */
const APOSTROPHES = /[\u02BB\u02BC\u2018\u2019\u0060\u00B4\u02B9\u02BF\u2032]/g;

export function normalizeApostrophes(s: string): string {
  return s.replace(APOSTROPHES, "'");
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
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
  ъ: "'",
  ы: 'i',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  ў: "o'",
  қ: 'q',
  ғ: "g'",
  ҳ: 'h',
};
const CYR_VOWELS = new Set('аеёиоуэюяўы');

/** Kirill → lotin (o'zbek imlosi; rus harflari ham yaqin shaklda). */
export function cyrillicToLatin(input: string): string {
  const s = input;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const lower = ch.toLowerCase();
    const isUpper = ch !== lower;
    let rep: string | undefined;
    if (lower === 'е') {
      // So'z boshida, unli yoki ъ/ь dan keyin "ye", aks holda "e".
      const prev = s[i - 1]?.toLowerCase();
      rep =
        !prev || !/[\p{L}]/u.test(prev) || CYR_VOWELS.has(prev) || prev === 'ъ' || prev === 'ь'
          ? 'ye'
          : 'e';
    } else if (lower === 'ц') {
      const prev = s[i - 1]?.toLowerCase();
      rep =
        prev && /[\p{L}]/u.test(prev) && !CYR_VOWELS.has(prev)
          ? 's'
          : prev && CYR_VOWELS.has(prev)
            ? 'ts'
            : 's';
    } else {
      rep = CYR_TO_LAT[lower];
    }
    if (rep === undefined) {
      out += ch;
      continue;
    }
    out += isUpper && rep ? rep[0].toUpperCase() + rep.slice(1) : rep;
  }
  return out;
}

/** Lotin → kirill (o'zbek imlosi). Digraflar: sh, ch, o', g', yo, yu, ya, ye. */
export function latinToCyrillic(input: string): string {
  const s = normalizeApostrophes(input);
  let out = '';
  const map: Record<string, string> = {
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
    c: 'к',
    w: 'в',
  };
  const isLetter = (c: string | undefined) => !!c && /[A-Za-z]/.test(c);
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    const lower = ch.toLowerCase();
    const next = s[i + 1]?.toLowerCase();
    const isUpper = ch !== lower;
    const up = (c: string) => (isUpper ? c.toUpperCase() : c);
    const two = lower + (next ?? '');
    if ((lower === 'o' || lower === 'g') && next === "'") {
      out += up(lower === 'o' ? 'ў' : 'ғ');
      i += 2;
      continue;
    }
    if (two === 'sh' || two === 'ch') {
      out += up(two === 'sh' ? 'ш' : 'ч');
      i += 2;
      continue;
    }
    if (lower === 'y' && next && 'oaue'.includes(next)) {
      const rep = { o: 'ё', a: 'я', u: 'ю', e: 'е' }[next as 'o' | 'a' | 'u' | 'e'];
      out += up(rep);
      i += 2;
      continue;
    }
    if (lower === 'e' && !isLetter(s[i - 1])) {
      out += up('э');
      i += 1;
      continue;
    }
    if (ch === "'") {
      out += isLetter(s[i - 1]) && isLetter(s[i + 1]) ? 'ъ' : "'";
      i += 1;
      continue;
    }
    const rep = map[lower];
    out += rep ? up(rep) : ch;
    i += 1;
  }
  return out;
}

const HAS_CYRILLIC = /[\u0400-\u04FF]/;

export const hasCyrillic = (s: string) => HAS_CYRILLIC.test(s);

/** Qidiruv kaliti: NFC, kichik harf, apostroflar bir xil, kirill → lotin, ortiqcha bo'shliqlar olib tashlanadi. */
export function normalizeQuery(q: string): string {
  let s = normalizeApostrophes(q.normalize('NFC')).toLowerCase();
  if (hasCyrillic(s)) s = cyrillicToLatin(s).toLowerCase();
  return s
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tutuq belgisisiz shakl: "o'zbek" → "ozbek", "g'alaba" → "galaba". */
export const stripApostrophes = (s: string) => s.replace(/'/g, '');

/** Indeks uchun muqobil shakllar: normallashgan lotin, kirill va tutuqsiz lotin (takrorlarsiz). */
export function searchForms(value: string | null | undefined): string[] {
  if (!value) return [];
  const original = normalizeApostrophes(value.normalize('NFC')).trim();
  if (!original) return [];
  const latin = hasCyrillic(original) ? cyrillicToLatin(original) : original;
  const cyr = hasCyrillic(original) ? original : latinToCyrillic(original);
  const forms = new Set([
    latin.toLowerCase(),
    cyr.toLowerCase(),
    stripApostrophes(latin.toLowerCase()),
  ]);
  return [...forms].filter(Boolean);
}
