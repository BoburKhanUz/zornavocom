'use client';
import { buildDictionaries, useI18n, type Messages, type Path } from '@zornavo/panel-ui';
import { uz, type StudioMessages } from '@/messages/uz';
import { ru } from '@/messages/ru';
import { en } from '@/messages/en';

export const dictionaries = buildDictionaries<StudioMessages>(uz, ru, en) as unknown as Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', Messages>;

export type StudioKey = Path<StudioMessages>;

/** Tiplangan tarjima: noto'g'ri kalit typecheck'da xato beradi. */
export function useT() {
  const { t, locale, setLocale } = useI18n();
  return { t: t as (key: StudioKey, vars?: Record<string, string | number>) => string, locale, setLocale };
}
