import { LEGAL_DOCUMENTS, type LegalSlug, type Locale } from '@zornavo/shared';

/** Hujjat slug → i18n kaliti (`legal.<key>`) — futer, sarlavha zaxirasi. */
export const LEGAL_TITLE_KEYS: Record<LegalSlug, string> = {
  terms: 'terms',
  privacy: 'privacy',
  cookies: 'cookies',
  copyright: 'copyright',
  'community-guidelines': 'communityGuidelines',
  'advertising-policy': 'advertisingPolicy',
};

/** Futer/navigatsiya tartibi. */
export const LEGAL_LINKS = LEGAL_DOCUMENTS.map((d) => ({ slug: d.slug, href: `/${d.slug}`, key: LEGAL_TITLE_KEYS[d.slug] }));

export const LOCALE_NAME_KEYS: Record<Locale, string> = {
  'uz-Latn': 'languageUzLatn',
  'uz-Cyrl': 'languageUzCyrl',
  ru: 'languageRu',
  en: 'languageEn',
};

const UZ_MONTHS = {
  'uz-Latn': ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  'uz-Cyrl': ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентабр', 'октабр', 'ноябр', 'декабр'],
} as const;

/**
 * Sana (Toshkent vaqti). O'zbek tillari uchun o'zimiz formatlaymiz: brauzerlarning ko'pida `uz` ICU ma'lumoti yo'q
 * ("2027 M01 23" kabi chiqadi) — server va brauzer bir xil natija beradi: "23-yanvar, 2027".
 */
export function formatLegalDate(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  if (locale === 'uz-Latn' || locale === 'uz-Cyrl') {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tashkent', year: 'numeric', month: 'numeric', day: 'numeric' })
        .formatToParts(d)
        .map((p) => [p.type, p.value]),
    );
    return `${parts.day}-${UZ_MONTHS[locale][Number(parts.month) - 1]}, ${parts.year}`;
  }
  const out = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'Asia/Tashkent' }).format(d);
  // ru: "23 января 2027 г." — matnlar nuqta bilan tugaydi, "г.." bo'lmasligi uchun qisqartma olib tashlanadi.
  return locale === 'ru' ? out.replace(/\s*г\.$/, '') : out;
}
