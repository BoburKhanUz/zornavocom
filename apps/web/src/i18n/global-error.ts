import type { Locale } from '@zornavo/shared';

/** `app/global-error.tsx` matnlari: u ildiz layout o'rniga chiqadi, next-intl provayderi yo'q. */
export const globalErrorMessages: Record<
  Locale,
  { title: string; description: string; retry: string }
> = {
  'uz-Latn': {
    title: 'Nimadir xato ketdi',
    description: 'Sahifani qayta yuklab koʻring.',
    retry: 'Qayta yuklash',
  },
  'uz-Cyrl': {
    title: 'Нимадир хато кетди',
    description: 'Саҳифани қайта юклаб кўринг.',
    retry: 'Қайта юклаш',
  },
  ru: {
    title: 'Что-то пошло не так',
    description: 'Попробуйте перезагрузить страницу.',
    retry: 'Перезагрузить',
  },
  en: {
    title: 'Something went wrong',
    description: 'Try reloading the page.',
    retry: 'Reload',
  },
};
