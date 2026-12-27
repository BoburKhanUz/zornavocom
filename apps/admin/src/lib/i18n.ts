'use client';
import { useI18n, type Path } from '@zornavo/panel-ui';
import type { AdminMessages } from '@/messages/uz';

export { dictionaries } from './dictionaries';

export type AdminKey = Path<AdminMessages>;

export function useT() {
  const { t, locale, setLocale } = useI18n();
  return {
    t: t as (key: AdminKey, vars?: Record<string, string | number>) => string,
    locale,
    setLocale,
  };
}
