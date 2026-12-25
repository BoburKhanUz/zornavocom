import type { Locale } from '@zornavo/shared';
import en from './messages/en.json';
import ru from './messages/ru.json';
import uzCyrl from './messages/uz-Cyrl.json';
import uzLatn from './messages/uz-Latn.json';

/** "Erta tinglash" tarjimalari (`presale.*` nomlar maydoni) — `i18n/request.ts` da umumiy xabarlarga qo'shiladi. */
export const presaleMessages: Record<Locale, typeof uzLatn> = {
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
  ru,
  en,
};
