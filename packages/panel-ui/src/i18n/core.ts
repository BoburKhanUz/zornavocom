/**
 * Yengil i18n yadrosi. Asosiy lug'at — o'zbek (lotin). O'zbek (kirill) lug'ati lotin lug'atidan
 * avtomatik transliteratsiya qilinadi (kerak bo'lsa alohida kalitlarni qo'lda ustidan yozish mumkin).
 */
import { latnToCyrl, type Locale } from '@zornavo/shared';

export type Messages = { [key: string]: string | Messages };

/** Lug'at to'liqligini tekshirish uchun: asosiy lug'at bilan bir xil shakl, qiymatlar — string. */
export type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };

/** 'a.b.c' ko'rinishidagi kalit yo'llari. */
export type Path<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Path<T[K], `${P}${K}.`>;
}[keyof T & string];

/** O'zbek lotin → kirill transliteratori `@zornavo/shared` da (barcha ilovalar uchun yagona qoidalar). */
export { latnToCyrl };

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
