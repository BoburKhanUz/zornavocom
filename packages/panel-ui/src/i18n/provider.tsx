'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Locale } from '@zornavo/shared';
import { createTranslator, type Messages } from './core';
import { LOCALE_COOKIE } from '../security';

type TFn = (key: string, vars?: Record<string, string | number>) => string;
interface I18nCtx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: TFn;
}

const Ctx = createContext<I18nCtx | null>(null);

export function I18nProvider({
  initialLocale,
  dictionaries,
  children,
}: {
  initialLocale: Locale;
  dictionaries: Record<Locale, Messages>;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const t = useMemo(
    () => createTranslator(dictionaries[locale], dictionaries['uz-Latn']),
    [dictionaries, locale],
  );
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
  }, []);
  useEffect(() => {
    document.documentElement.lang =
      locale === 'uz-Latn' ? 'uz-Latn' : locale === 'uz-Cyrl' ? 'uz-Cyrl' : locale;
  }, [locale]);
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider topilmadi');
  return v;
}

export const LOCALE_LABELS: Record<Locale, { short: string; name: string }> = {
  'uz-Latn': { short: 'Oʻz', name: 'Oʻzbekcha' },
  'uz-Cyrl': { short: 'Ўз', name: 'Ўзбекча' },
  ru: { short: 'Ру', name: 'Русский' },
  en: { short: 'En', name: 'English' },
};
