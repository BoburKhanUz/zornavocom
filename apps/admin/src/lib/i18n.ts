'use client';
import { buildDictionaries, useI18n, type Messages, type Path } from '@zornavo/panel-ui';
import { uz, type AdminMessages } from '@/messages/uz';
import { ru } from '@/messages/ru';
import { en } from '@/messages/en';

export const dictionaries = buildDictionaries<AdminMessages>(uz, ru, en) as unknown as Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', Messages>;

export type AdminKey = Path<AdminMessages>;

export function useT() {
  const { t, locale, setLocale } = useI18n();
  return { t: t as (key: AdminKey, vars?: Record<string, string | number>) => string, locale, setLocale };
}
