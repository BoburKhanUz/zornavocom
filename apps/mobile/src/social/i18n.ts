import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { i18n } from '@/i18n';
import en from './locales/en';
import ru from './locales/ru';
import uzCyrl from './locales/uz-Cyrl';
import uzLatn, { type SocialTranslation } from './locales/uz-Latn';

export const SOCIAL_NS = 'social';

/** Ijtimoiy qatlam tarjimalari asosiy `translation` resurslarini o'zgartirmasdan alohida nomlar maydoniga qo'shiladi. */
export const SOCIAL_BUNDLES = { 'uz-Latn': uzLatn, 'uz-Cyrl': uzCyrl, ru, en } as const;
for (const [lng, res] of Object.entries(SOCIAL_BUNDLES)) {
  if (!i18n.hasResourceBundle(lng, SOCIAL_NS))
    i18n.addResourceBundle(lng, SOCIAL_NS, res, true, true);
}

type Key = keyof SocialTranslation | `reason.${keyof SocialTranslation['reason']}` | (string & {});
export type SocialT = (key: Key, opts?: Record<string, unknown>) => string;

/** `social` nomlar maydoni uchun tarjima funksiyasi (til o'zgarsa qayta render). */
export function useSocialT(): { t: SocialT; locale: string } {
  const { i18n: inst } = useTranslation();
  const lng = inst.language;
  const t = useCallback<SocialT>(
    (key, opts) => (inst.t as unknown as SocialT)(key, { ...opts, ns: SOCIAL_NS, lng }),
    [inst, lng],
  );
  return { t, locale: lng };
}

/** Komponentdan tashqarida (toast, radio). */
export const socialT: SocialT = (key, opts) =>
  (i18n.t as unknown as SocialT)(key, { ...opts, ns: SOCIAL_NS });
