'use client';

import { formatDate, formatNumber, type PlanCode } from '@zornavo/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { isApiError } from '@/lib/api/errors';
import { useApiErrorText } from '@/lib/api/error-text';
import { cn } from '@/lib/utils/cn';
import { billingMessages } from './i18n';

/** Tiyin → "25 000" (so'm, kasrsiz agar butun bo'lsa). O'zbek/rus: bo'sh joy, ingliz: vergul — @zornavo/shared. */
export function useMoney() {
  const locale = useLocale();
  return (minor: number) =>
    formatNumber(minor / 100, locale, { maxFraction: 2, minFraction: minor % 100 ? 2 : 0 });
}

export function useDate() {
  const locale = useLocale();
  // O'zbekcha: kk.oo.yyyy (Toshkent vaqti), ru/en: uzun shakl — @zornavo/shared formatDate
  return (iso: string | null | undefined) =>
    iso ? formatDate(iso, locale, locale.startsWith('uz') ? { month: 'numeric' } : {}) : '';
}

/** API xato kodi → tarjima (`billing.errors.*`). */
export function useErrorText() {
  const t = useTranslations('billing.errors');
  const apiText = useApiErrorText();
  return (e: unknown) => {
    const code = isApiError(e) ? e.code : 'default';
    return t.has(code) ? t(code) : (apiText(e) ?? t('default'));
  };
}

export function usePlanName() {
  const t = useTranslations('billing.plans');
  return (code: PlanCode) => t(code);
}

/** Sidebar havolasi uchun (asosiy xabarlar provayderidan tashqarida ham ishlaydi). */
export function usePremiumNavLabel(): string {
  const locale = useLocale() as keyof typeof billingMessages;
  return (billingMessages[locale] ?? billingMessages['uz-Latn']).nav.premium;
}

export function Card({
  title,
  children,
  className,
  action,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      className={cn('rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6', className)}
    >
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && (
            <h2 id={id} className="text-lg font-bold">
              {title}
            </h2>
          )}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatusPill({
  tone,
  children,
}: {
  tone: 'gold' | 'green' | 'red' | 'muted';
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold',
        tone === 'gold' && 'bg-accent/15 text-accent',
        tone === 'green' && 'bg-success/15 text-success',
        tone === 'red' && 'bg-danger/15 text-danger',
        tone === 'muted' && 'bg-white/10 text-fg-2',
      )}
    >
      {children}
    </span>
  );
}

export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
