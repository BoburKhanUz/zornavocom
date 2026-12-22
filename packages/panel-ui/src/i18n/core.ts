/**
 * Yengil i18n yadrosi. Asosiy lug'at — o'zbek (lotin). O'zbek (kirill) lug'ati lotin lug'atidan
 * avtomatik transliteratsiya qilinadi (kerak bo'lsa alohida kalitlarni qo'lda ustidan yozish mumkin).
 */
import type { Locale } from '@zornavo/shared';

export type Messages = { [key: string]: string | Messages };

/** Lug'at to'liqligini tekshirish uchun: asosiy lug'at bilan bir xil shakl, qiymatlar — string. */
export type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };

/** 'a.b.c' ko'rinishidagi kalit yo'llari. */
export type Path<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Path<T[K], `${P}${K}.`>;
}[keyof T & string];

const APOS = /['‘’ʻʼ`]/;
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'ў']);
const SINGLE: Record<string, string> = {
  a: 'а', b: 'б', c: 'ц', d: 'д', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н',
  o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х', y: 'й', z: 'з',
};
/** Transliteratsiya qilinmaydigan so'zlar (brendlar, texnik atamalar). */
const PROTECTED = new Set([
  'zornavo', 'click', 'payme', 'uzum', 'eskiz', 'playmobile', 'onlinegroup', 'telegram', 'instagram', 'youtube', 'tiktok',
  'visa', 'mastercard', 'google', 'authenticator', 'turnstile', 'cloudflare', 'ios', 'android', 'web', 'spotify', 'e-imzo', 'premium',
  'duo', 'wrapped', 'hls', 'aac', 'flac', 'wav', 'mp3', 'lufs', 'totp', 'qr', 'cdn', 'api', 'url',
]);
/** Katta harfli qisqartmalardan transliteratsiya qilinadiganlari. */
const CAPS_TRANSLIT = new Set(['STIR', 'SMS', 'MFO', 'INN', 'IP']);

function isUpper(ch: string) {
  return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
}

function convertWord(word: string): string {
  const lower = word.toLowerCase();
  const allCaps = word.length > 1 && word === word.toUpperCase();
  let out = '';
  let i = 0;
  let prev = '';
  while (i < lower.length) {
    const c = lower[i];
    const n = lower[i + 1] ?? '';
    let piece: string;
    let step = 1;
    if ((c === 'o' || c === 'g') && APOS.test(n)) {
      piece = c === 'o' ? 'ў' : 'ғ';
      step = 2;
    } else if (c === 's' && n === 'h') {
      piece = 'ш';
      step = 2;
    } else if (c === 'c' && n === 'h') {
      piece = 'ч';
      step = 2;
    } else if (c === 'y' && n === 'o' && APOS.test(lower[i + 2] ?? '')) {
      piece = 'й';
    } else if (c === 'y' && (n === 'o' || n === 'u' || n === 'a' || n === 'e')) {
      piece = { o: 'ё', u: 'ю', a: 'я', e: 'е' }[n]!;
      step = 2;
    } else if (c === 'e') {
      piece = i === 0 || VOWELS.has(prev) ? 'э' : 'е';
    } else if (APOS.test(c)) {
      piece = 'ъ';
    } else {
      piece = SINGLE[c] ?? word[i];
    }
    const upper = allCaps || isUpper(word[i]);
    out += upper ? piece.toUpperCase() : piece;
    prev = piece === 'ў' ? 'ў' : c;
    i += step;
  }
  return out;
}

/** O'zbek lotin yozuvidan kirillga. {placeholder}, URL va email'lar o'zgarmaydi. */
export function latnToCyrl(text: string): string {
  return text
    .split(/(\{[^}]+\}|https?:\/\/\S+|[\w.+-]+@[\w.-]+)/)
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return seg.replace(/[A-Za-z]+(?:['‘’ʻʼ`][A-Za-z]+)*['‘’ʻʼ`]?/g, (w) => {
        const bare = w.replace(/['‘’ʻʼ`]$/, '');
        if (PROTECTED.has(bare.toLowerCase())) return w;
        if (bare.length > 1 && bare === bare.toUpperCase() && !CAPS_TRANSLIT.has(bare)) return w;
        return convertWord(w);
      });
    })
    .join('');
}

export function mapMessages<T extends Messages>(m: T, fn: (s: string) => string): T {
  const out: Messages = {};
  for (const [k, v] of Object.entries(m)) out[k] = typeof v === 'string' ? fn(v) : mapMessages(v, fn);
  return out as T;
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function lookup(messages: Messages, key: string): string | undefined {
  const parts = key.split('.');
  let cur: string | Messages | undefined = messages;
  for (let i = 0; i < parts.length; i++) {
    if (cur === undefined || typeof cur === 'string') return undefined;
    // Kalitning o'zida nuqta bo'lishi mumkin (masalan, ruxsat nomlari: 'catalog.edit')
    const rest = parts.slice(i).join('.');
    if (i < parts.length - 1 && typeof cur[rest] === 'string') return cur[rest] as string;
    cur = cur[parts[i]!];
  }
  return typeof cur === 'string' ? cur : undefined;
}

export function createTranslator(messages: Messages, fallback?: Messages) {
  return (key: string, vars?: Record<string, string | number>) => {
    const s = lookup(messages, key) ?? (fallback ? lookup(fallback, key) : undefined);
    if (s === undefined) {
      if (process.env.NODE_ENV !== 'production') console.warn(`[i18n] kalit topilmadi: ${key}`);
      return key;
    }
    return interpolate(s, vars);
  };
}

/** Lug'atlar to'plamini yaratish: uz-Cyrl avtomatik. */
export function buildDictionaries<T extends Messages>(base: T, ru: DeepStrings<T>, en: DeepStrings<T>, cyrlOverrides?: Partial<Record<string, string>>): Record<Locale, T> {
  let cyrl = mapMessages(base, latnToCyrl);
  if (cyrlOverrides) {
    cyrl = structuredClone(cyrl);
    for (const [path, value] of Object.entries(cyrlOverrides)) {
      const parts = path.split('.');
      let node = cyrl as Messages;
      for (const p of parts.slice(0, -1)) node = node[p] as Messages;
      node[parts[parts.length - 1]] = value!;
    }
  }
  return { 'uz-Latn': base, 'uz-Cyrl': cyrl, ru: ru as unknown as T, en: en as unknown as T };
}

export function isLocale(v: unknown): v is Locale {
  return v === 'uz-Latn' || v === 'uz-Cyrl' || v === 'ru' || v === 'en';
}
