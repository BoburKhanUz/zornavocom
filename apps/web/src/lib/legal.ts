import { LEGAL_DOCUMENTS, formatDate, type LegalSlug, type Locale } from '@zornavo/shared';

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
export const LEGAL_LINKS = LEGAL_DOCUMENTS.map((d) => ({
  slug: d.slug,
  href: `/${d.slug}`,
  key: LEGAL_TITLE_KEYS[d.slug],
}));

export const LOCALE_NAME_KEYS: Record<Locale, string> = {
  'uz-Latn': 'languageUzLatn',
  'uz-Cyrl': 'languageUzCyrl',
  ru: 'languageRu',
  en: 'languageEn',
};

/**
 * Sana (Toshkent vaqti). O'zbek tillari uchun o'zimiz formatlaymiz: brauzerlarning ko'pida `uz` ICU ma'lumoti yo'q
 * ("2027 M01 23" kabi chiqadi) — server va brauzer bir xil natija beradi: "23-yanvar, 2027".
 */
export function formatLegalDate(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  // O'zbekcha oy nomlari va Toshkent vaqti — @zornavo/shared (ICU ma'lumotiga bog'liq emas)
  if (locale === 'uz-Latn' || locale === 'uz-Cyrl') return formatDate(d, locale);
  const out = new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeZone: 'Asia/Tashkent',
  }).format(d);
  // ru: "23 января 2027 г." — matnlar nuqta bilan tugaydi, "г.." bo'lmasligi uchun qisqartma olib tashlanadi.
  return locale === 'ru' ? out.replace(/\s*г\.$/, '') : out;
}
