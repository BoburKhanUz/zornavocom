import { DEFAULT_LOCALE, LOCALES, type Locale } from '@zornavo/shared';
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en';
import ru from './locales/ru';
import uzCyrl from './locales/uz-Cyrl';
import uzLatn from './locales/uz-Latn';

export const LOCALE_LABELS: Record<Locale, string> = {
  'uz-Latn': 'Oʻzbekcha',
  'uz-Cyrl': 'Ўзбекча',
  ru: 'Русский',
  en: 'English',
};

/** Qurilma tilidan ilova tilini aniqlaydi: uz-Cyrl → kirill, uz → lotin, ru, en; boshqasi → uz-Latn. */
export function detectLocale(tags: { languageTag: string; languageCode?: string | null; languageScriptCode?: string | null }[]): Locale {
  for (const t of tags) {
    const tag = t.languageTag.toLowerCase();
    const code = (t.languageCode ?? tag.split('-')[0] ?? '').toLowerCase();
    if (code === 'uz') return tag.includes('cyrl') || t.languageScriptCode === 'Cyrl' ? 'uz-Cyrl' : 'uz-Latn';
    if (code === 'ru') return 'ru';
    if (code === 'en') return 'en';
  }
  return DEFAULT_LOCALE;
}

export function deviceLocale(): Locale {
  try {
    return detectLocale(getLocales());
  } catch {
    return DEFAULT_LOCALE;
  }
}

const i18next = createInstance();
void i18next.use(initReactI18next).init({
  resources: {
    'uz-Latn': { translation: uzLatn },
    'uz-Cyrl': { translation: uzCyrl },
    ru: { translation: ru },
    en: { translation: en },
  },
  lng: deviceLocale(),
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: [...LOCALES],
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});

export const i18n = i18next;

export function setLocale(locale: Locale) {
  void i18next.changeLanguage(locale);
}
