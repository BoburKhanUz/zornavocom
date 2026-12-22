import { DEFAULT_LOCALE, LOCALES, type Locale } from '@zornavo/shared';

export const LOCALE_COOKIE = 'NEXT_LOCALE';
export const locales = LOCALES;
export const defaultLocale = DEFAULT_LOCALE;

export const isLocale = (v: unknown): v is Locale =>
  typeof v === 'string' && (LOCALES as readonly string[]).includes(v);

/** Til tanlagichda ko'rsatiladigan nomlar (har biri o'z tilida). */
export const LOCALE_LABELS: Record<Locale, { native: string; short: string }> = {
  'uz-Latn': { native: 'Oʻzbekcha', short: 'UZ' },
  'uz-Cyrl': { native: 'Ўзбекча', short: 'ЎЗ' },
  ru: { native: 'Русский', short: 'RU' },
  en: { native: 'English', short: 'EN' },
};

/** Accept-Language sarlavhasidan eng mos tilni tanlash. */
export function negotiateLocale(header: string | null): Locale {
  if (!header) return defaultLocale;
  const prefs = header
    .split(',')
    .map((p) => {
      const [tag = '', q] = p.trim().split(';q=');
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { tag } of prefs) {
    if (tag.startsWith('uz-cyrl')) return 'uz-Cyrl';
    if (tag.startsWith('uz')) return 'uz-Latn';
    if (tag.startsWith('ru')) return 'ru';
    if (tag.startsWith('en')) return 'en';
  }
  return defaultLocale;
}
