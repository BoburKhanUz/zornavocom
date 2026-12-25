import { API_ERROR_MESSAGES, LOCALES, VALIDATION_MESSAGES, type Locale } from '@zornavo/shared';
import { createTranslator, type Messages } from '@zornavo/panel-ui/i18n';
import { uz, type StudioMessages } from '@/messages/uz';
import { uzCyrl } from '@/messages/uz-Cyrl';
import { ru } from '@/messages/ru';
import { en } from '@/messages/en';

/** Statik lug'atlar (uz-Cyrl — `messages/uz-Cyrl.ts`, uz-Latn'dan generatsiya qilinadi). */
export const catalogs: Record<Locale, StudioMessages> = {
  'uz-Latn': uz,
  'uz-Cyrl': uzCyrl as StudioMessages,
  ru: ru as StudioMessages,
  en: en as StudioMessages,
};

/**
 * Ishlatiladigan lug'atlar: `apiErrors` — API'ning barcha xato kodlari (@zornavo/shared) + Studio'ga xos aniqroq matnlar;
 * `validationCodes` — umumiy validatsiya kodlari (OTP/TOTP/2FA/telefon, @zornavo/shared) + panel kodlari (bank rekvizitlari).
 * Server komponentlari ham ishlatadi (shuning uchun 'use client' yo'q).
 */
export const dictionaries = Object.fromEntries(
  LOCALES.map((l) => [
    l,
    {
      ...catalogs[l],
      apiErrors: { ...API_ERROR_MESSAGES[l], ...catalogs[l].apiErrors },
      validationCodes: { ...VALIDATION_MESSAGES[l], ...catalogs[l].validationCodes },
    },
  ]),
) as unknown as Record<Locale, Messages>;

/** Server komponentlari uchun tarjimon (metadata va h.k.). */
export function serverT(locale: Locale) {
  return createTranslator(dictionaries[locale], dictionaries['uz-Latn']);
}
