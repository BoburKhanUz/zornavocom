'use client';
import { useI18n, type Path } from '@zornavo/panel-ui';
import type { StudioMessages } from '@/messages/uz';

export { dictionaries } from './dictionaries';

export type StudioKey = Path<StudioMessages>;

/** Tiplangan tarjima: noto'g'ri kalit typecheck'da xato beradi. */
export function useT() {
  const { t, locale, setLocale } = useI18n();
  return {
    t: t as (key: StudioKey, vars?: Record<string, string | number>) => string,
    locale,
    setLocale,
  };
}
