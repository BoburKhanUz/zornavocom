'use client';

import {
  qualityKbps,
  type AudioQuality,
  type BillingMe,
  type BillingPlan,
  type BillingPlanPrice,
  type CheckoutProvider,
  type PromoValidateResponse,
} from '@zornavo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Check,
  CreditCard,
  Crown,
  Download,
  Gauge,
  Infinity as InfinityIcon,
  Lock,
  Megaphone,
  SkipForward,
  Sparkles,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button, buttonClass } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/states';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { usePublicSettings } from '@/lib/listener-config';
import { PlanComparison } from '@/components/premium/plan-comparison';
import { TrialBanner } from '@/components/premium/premium-upsell-sheet';
import { billingApi, isSafeRedirect } from './billing-api';
import { newIdempotencyKey, useErrorText, useMoney, usePlanName } from './shared';

type Period = 'month' | 'year';

/** Premium sifat qatori: `high` → "Yuqori sifat (256 kbit/s)", `lossless` → alohida matn. */
export function premiumQualityFeature(q: AudioQuality): {
  key: 'features.quality' | 'features.qualityLossless';
  params: { kbps: number };
} {
  const kbps = qualityKbps(q);
  return kbps === null
    ? { key: 'features.qualityLossless', params: { kbps: 0 } }
    : { key: 'features.quality', params: { kbps } };
}

const FEATURE_ICONS = [
  ['oqim', InfinityIcon],
  ['adFree', Megaphone],
  ['quality', Gauge],
  ['offline', Download],
  ['skips', SkipForward],
  ['earlyAccess', Sparkles],
  ['family', Users],
] as const;

/**
 * Sinov ("N kun bepul") taklifi ko'rsatiladimi. Mehmon — ha (kirgach server hal qiladi). Kirgan foydalanuvchi —
 * faqat `/billing/me` aniq `trialAvailable: true` desa va u allaqachon Premium (obuna, oila, sinov, bepul rejim)
 * bo'lmasa. Ma'lumot yuklanmagan yoki xato bo'lsa — yo'q (Premium foydalanuvchiga taklif miltillamasin).
 */
export function trialOfferAvailable(
  authStatus: string,
  me:
    | (Pick<BillingMe, 'trialAvailable'> & {
        entitlement: Pick<BillingMe['entitlement'], 'premium'>;
      })
    | undefined,
): boolean {
  if (authStatus !== 'authenticated') return true;
  if (!me) return false;
  return me.trialAvailable && !me.entitlement.premium;
}

export function PaywallView() {
  const t = useTranslations('billing.paywall');
  const tc = useTranslations('billing.common');
  const tp = useTranslations('billing.providers');
  usePageChrome(t('title'));
  // I-8: sifat qatori sozlamadan (`premium_max_quality`) va yagona kbps jadvalidan — qo'lda yozilgan raqam yo'q.
  const publicSettings = usePublicSettings();
  const qualityFeature = premiumQualityFeature(publicSettings.premium_max_quality);
  const tf = useTranslations('freeTier');
  const money = useMoney();
  const planName = usePlanName();
  const errorText = useErrorText();
  const router = useRouter();
  const authStatus = useAuth((s) => s.status);
  const openLogin = useUi((s) => s.openLogin);

  const plans = useQuery({
    queryKey: ['billing', 'plans'],
    queryFn: () => billingApi().plans(),
    staleTime: 60_000,
  });
  const me = useQuery({
    queryKey: ['billing', 'me'],
    queryFn: () => billingApi().me(),
    enabled: authStatus === 'authenticated',
  });

  const [period, setPeriod] = useState<Period>('month');
  const [planCode, setPlanCode] = useState<string>('individual');
  const [provider, setProvider] = useState<CheckoutProvider | null>(null);
  const [promo, setPromo] = useState('');
  const [promoResult, setPromoResult] = useState<(PromoValidateResponse & { code: string }) | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const idemKey = useRef(newIdempotencyKey());

  const providers = useMemo(() => plans.data?.providers ?? [], [plans.data]);
  useEffect(() => {
    if (!provider && providers.length) setProvider(providers[0]!);
  }, [provider, providers]);

  const selected = useMemo(() => {
    const plan = plans.data?.plans.find((p) => p.code === planCode) ?? plans.data?.plans[0];
    const price = plan?.prices.find((p) => p.period === period) ?? plan?.prices[0];
    return plan && price ? { plan, price } : null;
  }, [plans.data, planCode, period]);

  // Narx yoki promo o'zgarsa — yangi urinish (yangi idempotency kaliti), eski promo natijasi bekor.
  useEffect(() => {
    idemKey.current = newIdempotencyKey();
    setPromoResult(null);
    setError(null);
  }, [selected?.price.id, provider]);

  const trialAvailable = trialOfferAvailable(authStatus, me.data);
  const trialDays = selected && trialAvailable ? selected.price.trialDays : 0;
  const freeMode = plans.data?.allFreeMode ?? false;
  const hasPremium =
    me.data?.entitlement.source === 'subscription' || me.data?.entitlement.source === 'family';

  const validate = useMutation({
    mutationFn: (code: string) => billingApi().validatePromo(code, selected!.price.id),
    onSuccess: (r, code) => setPromoResult({ ...r, code }),
    onError: (e) => setError(errorText(e)),
  });

  const checkout = useMutation({
    mutationFn: () =>
      billingApi().checkout(
        {
          planPriceId: selected!.price.id,
          provider: provider!,
          promoCode: promoResult?.valid ? promoResult.code : undefined,
          useTrial: trialDays > 0,
        },
        idemKey.current,
      ),
    onSuccess: (r) => {
      if (r.kind === 'activated') router.push('/account/subscription');
      else if (isSafeRedirect(r.redirectUrl)) window.location.assign(r.redirectUrl);
      else setError(errorText(null));
    },
    onError: (e) => setError(errorText(e)),
  });

  const submit = () => {
    setError(null);
    if (authStatus !== 'authenticated') return openLogin('generic');
    if (!selected || !provider) return;
    checkout.mutate();
  };

  if (plans.isError) return <ErrorState onRetry={() => void plans.refetch()} />;

  const total = promoResult?.valid
    ? promoResult.finalAmountMinor
    : (selected?.price.amountMinor ?? 0);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-2 md:px-6 lg:px-8">
      <header className="relative overflow-hidden rounded-3xl border border-accent/20 bg-gradient-to-br from-accent/15 via-surface to-bg px-6 py-10 md:px-10 md:py-14">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-accent/20 blur-3xl"
        />
        <div className="relative flex flex-col items-start gap-4">
          <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-accent text-on-accent shadow-glow">
            <Crown className="size-7" aria-hidden />
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight md:text-5xl">{t('title')}</h1>
          <p className="max-w-xl text-base text-fg-2 md:text-lg">{t('subtitle')}</p>
        </div>
      </header>

      {freeMode && (
        <div
          role="status"
          className="mt-6 flex flex-col gap-4 rounded-2xl border border-accent/40 bg-accent/10 p-5 md:flex-row md:items-center md:justify-between md:p-6"
        >
          <div>
            <h2 className="text-lg font-bold text-accent">{t('freeModeTitle')}</h2>
            <p className="mt-1 text-sm text-fg-2">{t('freeModeText')}</p>
          </div>
          <Link href="/" className={buttonClass({ className: 'shrink-0' })}>
            {t('freeModeCta')}
          </Link>
        </div>
      )}

      {!freeMode && <TrialBanner className="mt-6" />}
      {!freeMode && authStatus !== 'authenticated' && publicSettings.welcome_trial_days > 0 && (
        <div
          role="status"
          data-testid="trial-offer"
          className="mt-6 flex flex-col gap-4 rounded-2xl border border-accent/40 bg-accent/10 p-5 md:flex-row md:items-center md:justify-between md:p-6"
        >
          <div>
            <h2 className="text-lg font-bold text-accent">
              {tf('trial.offer', { days: publicSettings.welcome_trial_days })}
            </h2>
            <p className="mt-1 text-sm text-fg-2">{tf('trial.offerText')}</p>
          </div>
          <Button className="shrink-0" onClick={() => openLogin('generic')}>
            {tf('upsell.ctaTrial', { days: publicSettings.welcome_trial_days })}
          </Button>
        </div>
      )}

      {hasPremium && !freeMode && (
        <div
          role="status"
          className="mt-6 flex flex-col gap-4 rounded-2xl border border-success/30 bg-success/10 p-5 md:flex-row md:items-center md:justify-between"
        >
          <p className="font-semibold">{t('alreadyPremium')}</p>
          <Link
            href="/account/subscription"
            className={buttonClass({ variant: 'outline', size: 'sm' })}
          >
            {t('manage')}
          </Link>
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div>
          <div
            role="radiogroup"
            aria-label={t('periodLabel')}
            className="inline-flex rounded-full border border-white/10 bg-surface p-1"
          >
            {(['month', 'year'] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={period === p}
                onClick={() => setPeriod(p)}
                className={cn(
                  'flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors sm:px-5',
                  period === p ? 'bg-accent text-on-accent' : 'text-fg-2 hover:text-fg',
                )}
              >
                {p === 'month' ? t('monthly') : t('yearly')}
                {p === 'year' && (
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11px] font-bold',
                      period === p ? 'bg-black/15' : 'bg-accent/15 text-accent',
                    )}
                  >
                    {t('yearlySave')}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div
            role="radiogroup"
            aria-label={t('choose')}
            className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            {plans.isPending
              ? [0, 1, 2].map((i) => (
                  <div key={i} className="h-48 animate-pulse rounded-2xl bg-surface" />
                ))
              : plans.data.plans.map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    price={plan.prices.find((p) => p.period === period) ?? plan.prices[0]!}
                    selected={selected?.plan.id === plan.id}
                    trialAvailable={trialAvailable && !freeMode}
                    onSelect={() => setPlanCode(plan.code)}
                  />
                ))}
          </div>

          <section
            aria-labelledby="pw-features"
            className="mt-8 rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
          >
            <h2 id="pw-features" className="mb-4 text-lg font-bold">
              {t('featuresTitle')}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {FEATURE_ICONS.map(([key, Icon]) => (
                <li key={key} className="flex items-center gap-3">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="text-[15px]">
                    {key === 'quality'
                      ? t(qualityFeature.key, qualityFeature.params)
                      : t(`features.${key}`)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <PlanComparison className="mt-8" />
        </div>

        <aside
          aria-labelledby="pw-checkout"
          className="h-fit rounded-2xl border border-white/[0.08] bg-elevated p-5 md:p-6 xl:sticky xl:top-[calc(var(--header-h)+16px)]"
        >
          <h2 id="pw-checkout" className="text-lg font-bold">
            {selected ? planName(selected.plan.code) : '\u00a0'}
          </h2>
          {selected && (
            <p className="mt-1 text-sm text-fg-2">
              {tc('sum', { amount: money(selected.price.amountMinor) })}
              {selected.price.period === 'year' ? tc('perYear') : tc('perMonth')}
            </p>
          )}

          <fieldset className="mt-5" disabled={freeMode}>
            <legend className="mb-2 text-sm font-semibold text-fg-2">{t('payWith')}</legend>
            <div role="radiogroup" aria-label={t('payWith')} className="grid grid-cols-2 gap-2">
              {providers.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={provider === p}
                  onClick={() => setProvider(p)}
                  className={cn(
                    'flex h-12 items-center justify-center gap-1.5 rounded-xl border px-2 text-center text-[13px] font-semibold leading-tight transition-colors disabled:opacity-50',
                    provider === p
                      ? 'border-accent bg-accent/10 text-fg'
                      : 'border-white/10 text-fg-2 hover:border-white/25 hover:text-fg',
                  )}
                >
                  {p === 'card' && <CreditCard className="size-4" aria-hidden />}
                  {tp(p)}
                </button>
              ))}
            </div>
          </fieldset>

          <form
            className="mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (promo.trim().length >= 3 && selected && authStatus === 'authenticated')
                validate.mutate(promo.trim().toUpperCase());
              else if (authStatus !== 'authenticated') openLogin('generic');
            }}
          >
            <label htmlFor="pw-promo" className="mb-2 block text-sm font-semibold text-fg-2">
              {t('promoLabel')}
            </label>
            <div className="flex gap-2">
              <input
                id="pw-promo"
                value={promo}
                onChange={(e) => {
                  setPromo(e.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40));
                  setPromoResult(null);
                }}
                placeholder={t('promoPlaceholder')}
                autoComplete="off"
                disabled={freeMode}
                aria-describedby="pw-promo-status"
                className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-bg px-3 text-[15px] uppercase placeholder:normal-case placeholder:text-fg-3 focus:border-accent focus:outline-none"
              />
              <Button
                type="submit"
                variant="outline"
                disabled={freeMode || promo.trim().length < 3}
                loading={validate.isPending}
              >
                {t('promoApply')}
              </Button>
            </div>
            <p id="pw-promo-status" role="status" className="mt-2 min-h-5 text-sm">
              {promoResult &&
                (promoResult.valid ? (
                  <span className="text-success">
                    {promoResult.extraDays > 0 && promoResult.discountMinor === 0
                      ? t('promoExtraDays', { days: promoResult.extraDays })
                      : t('promoValid', { amount: money(promoResult.finalAmountMinor) })}
                  </span>
                ) : (
                  <span className="text-danger">{t('promoInvalid')}</span>
                ))}
            </p>
          </form>

          <div className="mt-3 flex items-baseline justify-between border-t border-white/10 pt-4">
            <span className="text-sm text-fg-2">{t('total')}</span>
            <span className="text-2xl font-extrabold">
              {trialDays > 0 ? tc('sum', { amount: '0' }) : tc('sum', { amount: money(total) })}
            </span>
          </div>
          {trialDays > 0 && (
            <p className="mt-1 text-right text-xs text-accent">{t('trial', { days: trialDays })}</p>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}

          <Button
            size="lg"
            className="mt-5 w-full"
            onClick={submit}
            disabled={freeMode || hasPremium || !selected || !provider}
            loading={checkout.isPending}
          >
            {checkout.isPending
              ? t('redirecting')
              : trialDays > 0
                ? t('startTrial')
                : t('pay', { amount: money(total) })}
          </Button>
          <p className="mt-4 flex gap-2 text-xs leading-relaxed text-fg-3">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t('secureNote')}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-fg-3">{t('terms')}</p>
        </aside>
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  price,
  selected,
  trialAvailable,
  onSelect,
}: {
  plan: BillingPlan;
  price: BillingPlanPrice;
  selected: boolean;
  trialAvailable: boolean;
  onSelect(): void;
}) {
  const t = useTranslations('billing.paywall');
  const tc = useTranslations('billing.common');
  const money = useMoney();
  const planName = usePlanName();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'relative flex flex-col rounded-2xl border p-5 text-left transition-[border-color,background-color,transform] active:scale-[0.99]',
        selected
          ? 'border-accent bg-accent/[0.07] shadow-glow'
          : 'border-white/[0.08] bg-surface hover:border-white/20',
      )}
    >
      <span className="flex items-center justify-between">
        <span className="text-lg font-bold">{planName(plan.code)}</span>
        <span
          aria-hidden
          className={cn(
            'inline-flex size-6 items-center justify-center rounded-full border',
            selected ? 'border-accent bg-accent text-on-accent' : 'border-white/25',
          )}
        >
          {selected && <Check className="size-4" strokeWidth={3} />}
        </span>
      </span>
      <span className="mt-1 inline-flex items-center gap-1.5 text-sm text-fg-2">
        <Users className="size-4" aria-hidden />
        {t('members', { count: plan.maxMembers })}
      </span>
      <span className="mt-5 flex items-baseline gap-1">
        <span className="text-[28px] font-extrabold leading-none tracking-tight">
          {money(price.amountMinor)}
        </span>
        <span className="text-sm text-fg-2">
          {tc('currency')}
          {price.period === 'year' ? tc('perYear') : tc('perMonth')}
        </span>
      </span>
      {trialAvailable && price.trialDays > 0 && (
        <span className="mt-4 inline-flex w-fit rounded-full bg-accent/15 px-2.5 py-1 text-xs font-semibold text-accent">
          {t('trialBadge', { days: price.trialDays })}
        </span>
      )}
    </button>
  );
}
