import {
  API_ERROR_MESSAGES,
  DEFAULT_LOCALE,
  LOCALES,
  VALIDATION_MESSAGES,
  firstValidationCode,
  isKnownApiErrorCode,
  isValidationCodeValue,
  type Locale,
} from '@zornavo/shared';
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en';
import ru from './locales/ru';
import uzCyrl from './locales/uz-Cyrl';
import uzLatn from './locales/uz-Latn';
import lEn from './listener/en';
import lRu from './listener/ru';
import lUzCyrl from './listener/uz-Cyrl';
import lUzLatn from './listener/uz-Latn';

export const LOCALE_LABELS: Record<Locale, string> = {
  'uz-Latn': 'Oʻzbekcha',
  'uz-Cyrl': 'Ўзбекча',
  ru: 'Русский',
  en: 'English',
};

/** Qurilma tilidan ilova tilini aniqlaydi: uz-Cyrl → kirill, uz → lotin, ru, en; boshqasi → uz-Latn. */
export function detectLocale(
  tags: { languageTag: string; languageCode?: string | null; languageScriptCode?: string | null }[],
): Locale {
  for (const t of tags) {
    const tag = t.languageTag.toLowerCase();
    const code = (t.languageCode ?? tag.split('-')[0] ?? '').toLowerCase();
    if (code === 'uz')
      return tag.includes('cyrl') || t.languageScriptCode === 'Cyrl' ? 'uz-Cyrl' : 'uz-Latn';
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
    // `apiErrors` — API'ning barcha xato kodlari matni; `validationCodes` — umumiy validatsiya kodlari
    // (Zod `message` / API `VALIDATION_ERROR.details[].message`). Ikkalasi ham @zornavo/shared'dan, 4 tilda.
    'uz-Latn': {
      translation: uzLatn,
      listener: lUzLatn,
      apiErrors: API_ERROR_MESSAGES['uz-Latn'],
      validationCodes: VALIDATION_MESSAGES['uz-Latn'],
    },
    'uz-Cyrl': {
      translation: uzCyrl,
      listener: lUzCyrl,
      apiErrors: API_ERROR_MESSAGES['uz-Cyrl'],
      validationCodes: VALIDATION_MESSAGES['uz-Cyrl'],
    },
    ru: {
      translation: ru,
      listener: lRu,
      apiErrors: API_ERROR_MESSAGES.ru,
      validationCodes: VALIDATION_MESSAGES.ru,
    },
    en: {
      translation: en,
      listener: lEn,
      apiErrors: API_ERROR_MESSAGES.en,
      validationCodes: VALIDATION_MESSAGES.en,
    },
  },
  lng: deviceLocale(),
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: [...LOCALES],
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});

export const i18n = i18next;

/** Umumiy validatsiya kodi (masalan `OTP_CODE_INVALID`) → joriy tildagi matn; kod bo'lmasa — `null`. */
export function validationText(code: unknown): string | null {
  if (!isValidationCodeValue(code)) return null;
  return (i18next.t as unknown as (k: string, o: { ns: string }) => string)(code, {
    ns: 'validationCodes',
  });
}

/**
 * API xato kodi → joriy tildagi matn (`apiErrors` nomlar maydoni); noma'lum kod — `null`.
 * `VALIDATION_ERROR` va `details` berilsa — birinchi umumiy validatsiya kodi matni (aniqroq).
 */
export function apiErrorText(code: string | null | undefined, details?: unknown): string | null {
  if (code === 'VALIDATION_ERROR') {
    const v = validationText(firstValidationCode(details));
    if (v) return v;
  }
  if (!code || !isKnownApiErrorCode(code)) return null;
  return (i18next.t as unknown as (k: string, o: { ns: string }) => string)(code, {
    ns: 'apiErrors',
  });
}

export function setLocale(locale: Locale) {
  void i18next.changeLanguage(locale);
}
