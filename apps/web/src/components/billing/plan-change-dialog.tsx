'use client';

import type {
  BillingPlan,
  BillingPlanPrice,
  CheckoutProvider,
  SubscriptionView,
} from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { cn } from '@/lib/utils/cn';
import { toast } from '@/stores/toast';
import { billingApi, isSafeRedirect } from './billing-api';
import { useDate, useErrorText, useMoney, usePlanName } from './shared';

interface Option {
  plan: BillingPlan;
  price: BillingPlanPrice;
}

/** Joriy narxdan boshqa barcha tarif × davr variantlari (joriy narx ro'yxatda "joriy" deb ko'rsatiladi). */
export function planOptions(plans: BillingPlan[]): Option[] {
  return plans.flatMap((plan) => plan.prices.map((price) => ({ plan, price })));
}

/**
 * Tarifni o'zgartirish (`POST /billing/subscription/change`): upgrade — darhol (proratsiya bilan to'lov sahifasiga
 * yo'naltiriladi yoki kredit yetsa darhol qo'llanadi), downgrade — davr oxirida (`scheduled`).
 */
export function PlanChangeDialog({
  open,
  onClose,
  sub,
}: {
  open: boolean;
  onClose(): void;
  sub: SubscriptionView;
}) {
  const t = useTranslations('billing.account');
  const tc = useTranslations('billing.common');
  const tw = useTranslations('billing.paywall');
  const tp = useTranslations('billing.providers');
  const planName = usePlanName();
  const money = useMoney();
  const date = useDate();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const plans = useQuery({
    queryKey: ['billing', 'plans'],
    queryFn: () => billingApi().plans(),
    enabled: open,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const providers = plans.data?.providers ?? [];
  const [provider, setProvider] = useState<CheckoutProvider | null>(null);
  const effectiveProvider =
    provider ??
    (providers.includes(sub.provider as CheckoutProvider)
      ? (sub.provider as CheckoutProvider)
      : providers[0]) ??
    null;

  const change = useMutation({
    mutationFn: () => billingApi().change(selected!, effectiveProvider!),
    onSuccess: async (r) => {
      if (r.kind === 'redirect') {
        if (isSafeRedirect(r.redirectUrl)) window.location.assign(r.redirectUrl);
        return;
      }
      toast({
        message:
          r.kind === 'scheduled'
            ? t('changeScheduled', { date: date(r.effectiveAt) })
            : t('changeApplied'),
      });
      await qc.invalidateQueries({ queryKey: ['billing'] });
      onClose();
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });

  const options = planOptions(plans.data?.plans ?? []);
  const currentPriceId = sub.price?.id ?? null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('changePlanTitle')}
      description={t('changePlanText')}
      className="sm:max-w-lg"
    >
      {plans.isPending ? (
        <div
          className="mt-6 h-40 animate-pulse rounded-xl bg-white/[0.04]"
          aria-busy="true"
          aria-label={tc('loading')}
        />
      ) : (
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (selected && effectiveProvider) change.mutate();
          }}
        >
          <fieldset>
            <legend className="sr-only">{t('changePlanTitle')}</legend>
            <div className="space-y-2">
              {options.map(({ plan, price }) => {
                const current = price.id === currentPriceId;
                const active = selected === price.id;
                return (
                  <label
                    key={price.id}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors',
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-white/10 hover:border-white/20',
                      current && 'cursor-default opacity-60',
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="plan-price"
                        value={price.id}
                        disabled={current}
                        checked={active}
                        onChange={() => setSelected(price.id)}
                        className="size-4 accent-accent"
                      />
                      <span>
                        <span className="block font-semibold">
                          Premium {planName(plan.code)} ·{' '}
                          {price.period === 'year' ? tw('yearly') : tw('monthly')}
                        </span>
                        <span className="block text-xs text-fg-3">
                          {tw('members', { count: plan.maxMembers })}
                          {current ? ` · ${t('currentPlan')}` : ''}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold">
                      {tc('sum', { amount: money(price.amountMinor) })}
                      <span className="font-normal text-fg-3">
                        {price.period === 'year' ? tc('perYear') : tc('perMonth')}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {providers.length > 0 && (
            <div>
              <label htmlFor="change-provider" className="mb-1 block text-sm font-semibold">
                {tw('payWith')}
              </label>
              <select
                id="change-provider"
                value={effectiveProvider ?? ''}
                onChange={(e) => setProvider(e.target.value as CheckoutProvider)}
                className="h-11 w-full rounded-xl border border-white/10 bg-bg px-4 text-sm"
              >
                {providers.map((p) => (
                  <option key={p} value={p}>
                    {tp(p)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Button
            type="submit"
            className="w-full"
            disabled={!selected || !effectiveProvider}
            loading={change.isPending}
          >
            {t('changePlanSubmit')}
          </Button>
        </form>
      )}
    </Modal>
  );
}
