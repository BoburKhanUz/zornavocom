import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { i18n } from '@/i18n';
import en from '@/i18n/locales/account/en';
import ru from '@/i18n/locales/account/ru';
import uzCyrl from '@/i18n/locales/account/uz-Cyrl';
import uzLatn from '@/i18n/locales/account/uz-Latn';

/** i18next nomlar maydoni (asosiy `translation`dagi `account.*` kalitlaridan alohida). */
export const ACCOUNT_NS = 'acct';

const bundles = { 'uz-Latn': uzLatn, 'uz-Cyrl': uzCyrl, ru, en } as const;
for (const [lng, res] of Object.entries(bundles)) {
  if (!i18n.hasResourceBundle(lng, ACCOUNT_NS))
    i18n.addResourceBundle(lng, ACCOUNT_NS, res, true, true);
}

export type AccountTFn = (key: string, opts?: Record<string, unknown>) => string;

/** Akkaunt ekranlari uchun tarjima (til o'zgarsa qayta render). */
export function useAccountT(): { t: AccountTFn; locale: string } {
  const { i18n: inst } = useTranslation();
  const lng = inst.language;
  const t = useCallback<AccountTFn>(
    (key, opts) => (inst.t as unknown as AccountTFn)(key, { ...opts, ns: ACCOUNT_NS, lng }),
    [inst, lng],
  );
  return { t, locale: lng };
}

export const accountBundles = bundles;
