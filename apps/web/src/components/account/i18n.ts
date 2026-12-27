import type { Locale } from '@zornavo/shared';
import en from './messages/en.json';
import ru from './messages/ru.json';
import uzCyrl from './messages/uz-Cyrl.json';
import uzLatn from './messages/uz-Latn.json';

/** Akkaunt tarjimalari (`account.*` nomlar maydoni): profil, maxfiylik, yordam, shikoyat, pleylist tahriri. */
export const accountMessages: Record<Locale, typeof uzLatn> = {
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
  ru,
  en,
};
