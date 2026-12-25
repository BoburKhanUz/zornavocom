import { API_ERROR_MESSAGES, LOCALES, VALIDATION_MESSAGES, type Locale } from '@zornavo/shared';
import { createTranslator, type Messages } from '@zornavo/panel-ui/i18n';
import { uz, type AdminMessages } from '@/messages/uz';
import { uzCyrl } from '@/messages/uz-Cyrl';
import { ru } from '@/messages/ru';
import { en } from '@/messages/en';

/** Statik lug'atlar (uz-Cyrl — `messages/uz-Cyrl.ts`, uz-Latn'dan generatsiya qilinadi). */
export const catalogs: Record<Locale, AdminMessages> = {
  'uz-Latn': uz,
  'uz-Cyrl': uzCyrl as AdminMessages,
  ru: ru as AdminMessages,
  en: en as AdminMessages,
};

/**
 * Ishlatiladigan lug'atlar: `apiErrors` — API'ning barcha xato kodlari matni; `validationCodes` — umumiy validatsiya
 * kodlari (OTP/TOTP/2FA/telefon) + panel kodlari (ikkalasi ham @zornavo/shared'dan, 4 tilda).
 */
export const dictionaries = Object.fromEntries(
  LOCALES.map((l) => [
    l,
    {
      ...catalogs[l],
      apiErrors: API_ERROR_MESSAGES[l],
      validationCodes: { ...VALIDATION_MESSAGES[l], ...catalogs[l].validationCodes },
    },
  ]),
) as unknown as Record<Locale, Messages>;

export function serverT(locale: Locale) {
  return createTranslator(dictionaries[locale], dictionaries['uz-Latn']);
}
