'use client';

import { formatNumber, type CheckoutProvider, type PresalePublicView } from '@zornavo/shared';
import { useMutation } from '@tanstack/react-query';
import { CreditCard } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { isApiError } from '@/lib/api/errors';
import { useApiErrorText } from '@/lib/api/error-text';
import { cn } from '@/lib/utils/cn';
import { isSafeRedirect } from '@/components/billing/billing-api';
import { payMoreExtra, presaleApi } from './presale-api';

type Choice =
  { kind: 'base' } | { kind: 'multiplier'; n: number } | { kind: 'custom'; totalUzs: number };

export function useUzs() {
  const locale = useLocale();
  return (uzs: number) => formatNumber(uzs, locale, { maxFraction: 0 });
}

/**
 * Sotib olish oynasi (web — doim mahalliy provayderlar): "ko'proq qo'llab-quvvatlash" (×2, ×3, o'z summasi),
 * to'lov usuli va jami. To'lov provayder sahifasida; qaytgach `/presale/return` holatni tekshiradi.
 */
export function PurchaseSheet({
  open,
  onClose,
  view,
}: {
  open: boolean;
  onClose(): void;
  view: PresalePublicView;
}) {
  const t = useTranslations('presale');
  const uzs = useUzs();
  const apiText = useApiErrorText();
  const customId = useId();
  const price = view.effectivePriceUzs;
  const maxTotal = price + view.payMoreMaxUzs;
  const [choice, setChoice] = useState<Choice>({ kind: 'base' });
  const [custom, setCustom] = useState('');
  const providers = view.purchase.providers;
  const [provider, setProvider] = useState<CheckoutProvider | null>(providers[0] ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!provider && providers.length) setProvider(providers[0]!);
  }, [provider, providers]);

  const extra = payMoreExtra(price, view.payMoreMaxUzs, choice);
  const total = price + extra;
  const customValue = Number(custom.replace(/\D/g, ''));
  const customInvalid = choice.kind === 'custom' && (customValue < price || customValue > maxTotal);

  const checkout = useMutation({
    mutationFn: () => presaleApi().checkout(view.id, { provider: provider!, payMoreUzs: extra }),
    onSuccess: (r) => {
      if (isSafeRedirect(r.redirectUrl)) window.location.assign(r.redirectUrl);
      else setError(t('errors.default'));
    },
    onError: (e) =>
      setError(
        isApiError(e) && e.statusCode === 401
          ? t('errors.loginRequired')
          : (apiText(e) ?? t('errors.default')),
      ),
  });

  const chip = (active: boolean) =>
    cn(
      'h-11 rounded-xl border px-3 text-sm font-semibold transition-colors',
      active
        ? 'border-accent bg-accent/10 text-fg'
        : 'border-white/10 text-fg-2 hover:border-white/25 hover:text-fg',
    );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('sheet.title')}
      description={t('sheet.subtitle', { title: view.album.title, artist: view.artist.name })}
    >
      <div className="mt-5 space-y-5">
        {view.allowPayMore && view.payMoreMaxUzs > 0 && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">{t('sheet.supportMore')}</legend>
            <p className="mb-3 text-xs text-fg-3">{t('sheet.supportMoreHint')}</p>
            <div
              role="radiogroup"
              aria-label={t('sheet.supportMore')}
              className="grid grid-cols-4 gap-2"
            >
              <button
                type="button"
                role="radio"
                aria-checked={choice.kind === 'base'}
                className={chip(choice.kind === 'base')}
                onClick={() => setChoice({ kind: 'base' })}
              >
                {t('sheet.base')}
              </button>
              {view.payMoreMultipliers
                .filter((n) => price * (n - 1) <= view.payMoreMaxUzs)
                .map((n) => {
                  const active = choice.kind === 'multiplier' && choice.n === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={chip(active)}
                      onClick={() => setChoice({ kind: 'multiplier', n })}
                    >
                      {t('sheet.times', { n })}
                    </button>
                  );
                })}
              <button
                type="button"
                role="radio"
                aria-checked={choice.kind === 'custom'}
                className={chip(choice.kind === 'custom')}
                onClick={() => setChoice({ kind: 'custom', totalUzs: customValue || price })}
              >
                {t('sheet.custom')}
              </button>
            </div>
            {choice.kind === 'custom' && (
              <div className="mt-3">
                <label htmlFor={customId} className="mb-1 block text-xs font-semibold text-fg-2">
                  {t('sheet.customLabel')}
                </label>
                <input
                  id={customId}
                  inputMode="numeric"
                  autoComplete="off"
                  value={custom}
                  placeholder={uzs(price * 2)}
                  aria-invalid={customInvalid || undefined}
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^\d\s]/g, '').slice(0, 12);
                    setCustom(v);
                    setChoice({ kind: 'custom', totalUzs: Number(v.replace(/\D/g, '')) });
                  }}
                  className={cn(
                    'h-11 w-full rounded-xl border bg-white/[0.04] px-3 text-base outline-none focus:border-accent',
                    customInvalid ? 'border-danger' : 'border-white/10',
                  )}
                />
                <p className={cn('mt-1 text-xs', customInvalid ? 'text-danger' : 'text-fg-3')}>
                  {t('sheet.customHint', { min: uzs(price), max: uzs(maxTotal) })}
                </p>
              </div>
            )}
          </fieldset>
        )}

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">{t('sheet.payWith')}</legend>
          {providers.length ? (
            <div
              role="radiogroup"
              aria-label={t('sheet.payWith')}
              className="grid grid-cols-2 gap-2"
            >
              {providers.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={provider === p}
                  onClick={() => setProvider(p)}
                  className={cn(
                    chip(provider === p),
                    'flex items-center justify-center gap-1.5 text-[13px]',
                  )}
                >
                  {p === 'card' && <CreditCard className="size-4" aria-hidden />}
                  {t(`providers.${p}`)}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-fg-2">{t('sheet.noProviders')}</p>
          )}
        </fieldset>

        <div className="flex items-baseline justify-between border-t border-white/10 pt-4">
          <span className="text-sm text-fg-2">{t('sheet.total')}</span>
          <span className="text-2xl font-extrabold tabular-nums" data-testid="presale-total">
            {t('price', { amount: uzs(total) })}
          </span>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button
          size="lg"
          className="w-full"
          disabled={!provider || customInvalid}
          loading={checkout.isPending}
          onClick={() => checkout.mutate()}
        >
          {t('sheet.pay', { amount: uzs(total) })}
        </Button>
        <p className="text-center text-xs text-fg-3">{t('sheet.redirectNote')}</p>
      </div>
    </Modal>
  );
}
