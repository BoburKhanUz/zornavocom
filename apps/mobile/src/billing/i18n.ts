import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { i18n } from '@/i18n';
import en from './locales/en';
import ru from './locales/ru';
import uzCyrl from './locales/uz-Cyrl';
import uzLatn from './locales/uz-Latn';

export const BILLING_NS = 'billing';

/** Billing tarjimalari asosiy `translation` resurslarini o'zgartirmasdan alohida nomlar maydoniga qo'shiladi. */
const bundles = { 'uz-Latn': uzLatn, 'uz-Cyrl': uzCyrl, ru, en } as const;
for (const [lng, res] of Object.entries(bundles)) {
  if (!i18n.hasResourceBundle(lng, BILLING_NS))
    i18n.addResourceBundle(lng, BILLING_NS, res, true, true);
}

type TFn = (key: string, opts?: Record<string, unknown>) => string;

/** `billing` nomlar maydoni uchun tarjima funksiyasi (til o'zgarsa qayta render). */
export function useBillingT(): { t: TFn; locale: string } {
  const { i18n: inst } = useTranslation();
  const lng = inst.language;
  const t = useCallback<TFn>(
    (key, opts) => (inst.t as unknown as TFn)(key, { ...opts, ns: BILLING_NS, lng }),
    [inst, lng],
  );
  return { t, locale: lng };
}

export function billingBundle(lng: string) {
  return bundles[lng as keyof typeof bundles] ?? uzLatn;
}
