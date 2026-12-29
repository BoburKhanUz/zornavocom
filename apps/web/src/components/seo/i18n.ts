import type { Locale } from '@zornavo/shared';
import { createTranslator } from 'next-intl';
import en from './messages/en.json';
import ru from './messages/ru.json';
import uzCyrl from './messages/uz-Cyrl.json';
import uzLatn from './messages/uz-Latn.json';

/** SEO matnlari (tavsif, H1, breadcrumb). Faqat serverda ishlatiladi — brauzerga yuborilmaydi. */
export const seoMessages: Record<Locale, typeof uzLatn> = {
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
  ru,
  en,
};

export const seoTranslator = (locale: Locale) =>
  createTranslator({ locale, messages: seoMessages[locale] });
export type SeoTranslator = ReturnType<typeof seoTranslator>;
