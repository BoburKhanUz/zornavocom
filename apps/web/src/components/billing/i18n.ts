import type { Locale } from '@zornavo/shared';
import en from './messages/en.json';
import ru from './messages/ru.json';
import uzCyrl from './messages/uz-Cyrl.json';
import uzLatn from './messages/uz-Latn.json';

/** Billing tarjimalari (`billing.*` nomlar maydoni) — ilovaning umumiy xabarlariga route group layout'ida qo'shiladi. */
export const billingMessages: Record<Locale, typeof uzLatn> = {
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
  ru,
  en,
};
