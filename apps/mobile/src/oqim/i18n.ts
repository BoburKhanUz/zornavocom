import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { i18n } from '@/i18n';
import en from './locales/en';
import ru from './locales/ru';
import uzCyrl from './locales/uz-Cyrl';
import uzLatn from './locales/uz-Latn';

export const OQIM_NS = 'oqim';
export const OQIM_BUNDLES = { 'uz-Latn': uzLatn, 'uz-Cyrl': uzCyrl, ru, en } as const;
for (const [lng, res] of Object.entries(OQIM_BUNDLES)) {
  if (!i18n.hasResourceBundle(lng, OQIM_NS)) i18n.addResourceBundle(lng, OQIM_NS, res, true, true);
}

export type OqimT = (key: string, opts?: Record<string, unknown>) => string;

export function useOqimT(): OqimT {
  const { i18n: inst } = useTranslation();
  const lng = inst.language;
  return useCallback<OqimT>(
    (key, opts) => (inst.t as unknown as OqimT)(key, { ...opts, ns: OQIM_NS, lng }),
    [inst, lng],
  );
}

/** Komponentdan tashqarida (toast). */
export const oqimT: OqimT = (key, opts) =>
  (i18n.t as unknown as OqimT)(key, { ...opts, ns: OQIM_NS });
