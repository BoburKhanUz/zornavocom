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

export function formatLegalDate(iso: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'Asia/Tashkent' }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}
