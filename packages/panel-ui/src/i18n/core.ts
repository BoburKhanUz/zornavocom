/**
 * Yengil i18n yadrosi. Asosiy lug'at — o'zbek (lotin). O'zbek (kirill) lug'ati build vaqtida generatsiya qilinadi
 * (`apps/<ilova>/src/messages/uz-Cyrl.ts`, `pnpm --filter <ilova> i18n:cyrl`) — runtime transliteratsiya yo'q.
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

export function isLocale(v: unknown): v is Locale {
  return v === 'uz-Latn' || v === 'uz-Cyrl' || v === 'ru' || v === 'en';
}
