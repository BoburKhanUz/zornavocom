'use client';

import {
  CHECKOUT_PROVIDERS,
  type BillingMe,
  type CheckoutProvider,
  type PaymentMethodView,
  type SubscriptionMemberView,
  type SubscriptionView,
} from '@zornavo/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, CreditCard, Crown, Plus, Receipt, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { toast } from '@/stores/toast';
import { billingApi, isSafeRedirect } from './billing-api';
import { PlanChangeDialog } from './plan-change-dialog';
import { Card, StatusPill, useDate, useErrorText, useMoney, usePlanName } from './shared';
import { TrialBanner } from '@/components/premium/premium-upsell-sheet';

const ME_KEY = ['billing', 'me'] as const;

export function SubscriptionPageView() {
  const t = useTranslations('billing.account');
  const tc = useTranslations('billing.common');
  usePageChrome(t('title'));
  const authStatus = useAuth((s) => s.status);
  const openLogin = useUi((s) => s.openLogin);
  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: () => billingApi().me(),
    enabled: authStatus === 'authenticated',
  });

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-2 md:px-6 lg:px-8">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight md:text-4xl">{t('title')}</h1>
      {authStatus === 'anonymous' ? (
        <EmptyState
          icon={Crown}
          title={tc('loginRequired')}
          action={{ label: tc('login'), onClick: () => openLogin('generic') }}
        />
      ) : me.isError ? (
        <ErrorState onRetry={() => void me.refetch()} />
      ) : !me.data ? (
        <div className="space-y-4" aria-busy="true" aria-label={tc('loading')}>
          <div className="h-48 animate-pulse rounded-2xl bg-surface" />
          <div className="h-32 animate-pulse rounded-2xl bg-surface" />
        </div>
      ) : (
        <Content me={me.data} />
      )}
    </div>
  );
}

function Content({ me }: { me: BillingMe }) {
  const t = useTranslations('billing.account');
  const sub = me.subscription;
  return (
    <div className="space-y-4">
      {me.allFreeMode && (
        <p
          role="status"
          className="rounded-2xl border border-accent/30 bg-accent/10 px-5 py-4 text-sm font-medium text-accent"
        >
          {t('freeModeNote')}
        </p>
      )}
      <TrialBanner />
      {sub ? (
        <>
          <PlanCard sub={sub} allFreeMode={me.allFreeMode} />
          {sub.role === 'owner' && sub.plan.maxMembers > 1 && <Members sub={sub} />}
          {sub.role === 'owner' && <PaymentMethods me={me} />}
        </>
      ) : (
        <Card>
          <EmptyState
            icon={Crown}
            title={t('noSubscription')}
            description={t('noSubscriptionText')}
            action={{ label: t('getPremium'), href: '/premium' }}
            className="py-8"
          />
        </Card>
      )}
      <History />
    </div>
  );
}

function useSubMutation<T>(fn: () => Promise<T>, onDone?: (r: T) => void) {
  const qc = useQueryClient();
  const errorText = useErrorText();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r) => {
      onDone?.(r);
      await qc.invalidateQueries({ queryKey: ['billing'] });
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
}

function PlanCard({ sub, allFreeMode }: { sub: SubscriptionView; allFreeMode: boolean }) {
  const t = useTranslations('billing.account');
  const ts = useTranslations('billing.status');
  const tc = useTranslations('billing.common');
  const tp = useTranslations('billing.providers');
  const planName = usePlanName();
  const date = useDate();
  const money = useMoney();
  const [provider, setProvider] = useState<CheckoutProvider>('payme');
  const [changing, setChanging] = useState(false);
  const owner = sub.role === 'owner';
  const canChange = owner && !allFreeMode && (sub.status === 'active' || sub.status === 'trialing');

  const cancel = useSubMutation(
    () => billingApi().cancel(),
    () => toast({ message: t('canceled') }),
  );
  const resume = useSubMutation(() => billingApi().resume());
  const undo = useSubMutation(() => billingApi().cancelPendingChange());
  const leave = useSubMutation(() => billingApi().leave());
  const renew = useSubMutation(
    () => billingApi().renew(provider),
    (r) => {
      if (r.kind === 'redirect' && isSafeRedirect(r.redirectUrl))
        window.location.assign(r.redirectUrl);
    },
  );

  const tone =
    sub.status === 'active'
      ? 'green'
      : sub.status === 'trialing'
        ? 'gold'
        : sub.status === 'past_due'
          ? 'red'
          : 'muted';
  const end = sub.status === 'trialing' ? sub.trialEndsAt : sub.currentPeriodEnd;
  const line =
    sub.status === 'past_due' && sub.graceUntil
      ? t('graceUntil', { date: date(sub.graceUntil) })
      : sub.status === 'trialing'
        ? t('trialEnds', { date: date(end) })
        : sub.cancelAtPeriodEnd || !sub.autoRenew
          ? t('endsOn', { date: date(end) })
          : t('renewsOn', { date: date(end) });

  return (
    <Card>
      <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-4">
          <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-accent text-on-accent shadow-glow">
            <Crown className="size-7" aria-hidden />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">Premium {planName(sub.plan.code)}</h2>
              <StatusPill tone={tone}>{ts(sub.status)}</StatusPill>
            </div>
            {owner && sub.price && (
              <p className="mt-1 text-sm text-fg-2">
                {tc('sum', { amount: money(sub.price.amountMinor) })}
                {sub.price.period === 'year' ? tc('perYear') : tc('perMonth')}
              </p>
            )}
            {!owner && (
              <p className="mt-1 text-sm text-fg-2">
                {t('memberOf', { plan: planName(sub.plan.code) })}
              </p>
            )}
            {owner && <p className="mt-3 text-[15px]">{line}</p>}
            {owner && (
              <p className="mt-1 text-sm text-fg-3">
                {sub.autoRenew ? t('autoRenewOn') : t('autoRenewOff')}
              </p>
            )}
            {sub.pendingChange && (
              <p className="mt-3 text-sm text-accent">
                {t('pendingChange', {
                  date: date(sub.pendingChange.effectiveAt),
                  plan: planName(sub.pendingChange.planCode),
                })}{' '}
                <button
                  type="button"
                  className="font-semibold underline underline-offset-2"
                  onClick={() => undo.mutate()}
                >
                  {t('undoChange')}
                </button>
              </p>
            )}
          </div>
        </div>
      </div>

      {owner &&
        !allFreeMode &&
        (sub.status === 'past_due' || !sub.autoRenew) &&
        !sub.cancelAtPeriodEnd && (
          <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] p-3">
            <label htmlFor="renew-provider" className="sr-only">
              {t('renewNow')}
            </label>
            <select
              id="renew-provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value as CheckoutProvider)}
              className="h-10 rounded-full border border-white/10 bg-bg px-4 text-sm"
            >
              {(['payme', 'click', 'uzum', 'card'] as const).map((p) => (
                <option key={p} value={p}>
                  {tp(p)}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={() => renew.mutate()} loading={renew.isPending}>
              {t('renewNow')}
            </Button>
          </div>
        )}

      <div className="mt-6 flex flex-wrap gap-3 border-t border-white/[0.06] pt-5">
        {canChange && (
          <Button size="sm" variant="outline" onClick={() => setChanging(true)}>
            {t('changePlan')}
          </Button>
        )}
        {owner &&
          (sub.cancelAtPeriodEnd ? (
            <Button size="sm" onClick={() => resume.mutate()} loading={resume.isPending}>
              {t('resume')}
            </Button>
          ) : (
            sub.status !== 'past_due' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => window.confirm(t('cancelConfirm')) && cancel.mutate()}
                loading={cancel.isPending}
              >
                {t('cancel')}
              </Button>
            )
          ))}
        {!owner && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => window.confirm(t('leaveConfirm')) && leave.mutate()}
            loading={leave.isPending}
          >
            {t('leave')}
          </Button>
        )}
      </div>
      {canChange && (
        <PlanChangeDialog open={changing} onClose={() => setChanging(false)} sub={sub} />
      )}
    </Card>
  );
}

function Members({ sub }: { sub: SubscriptionView }) {
  const t = useTranslations('billing.account');
  const tc = useTranslations('billing.common');
  const date = useDate();
  const [phone, setPhone] = useState('');
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const active = sub.members.filter((m) => m.status === 'active' || m.status === 'invited');
  const invite = useSubMutation(
    () => billingApi().invite(phone ? `+998${phone.replace(/\D/g, '').slice(-9)}` : undefined),
    (r) => {
      setLink({ url: r.inviteUrl, expiresAt: r.expiresAt });
      setPhone('');
    },
  );
  const removeMember = useMutation({ mutationFn: (id: string) => billingApi().removeMember(id) });
  const qc = useQueryClient();
  const errorText = useErrorText();

  return (
    <Card title={t('membersTitle', { count: active.length, max: sub.plan.maxMembers })}>
      <ul className="divide-y divide-white/[0.06]">
        {active.map((m) => (
          <MemberRow
            key={m.id}
            m={m}
            onRemove={() =>
              window.confirm(t('removeConfirm')) &&
              removeMember.mutate(m.id, {
                onSuccess: () => void qc.invalidateQueries({ queryKey: ['billing'] }),
                onError: (e) => toast({ message: errorText(e), tone: 'error' }),
              })
            }
          />
        ))}
      </ul>
      {active.length < sub.plan.maxMembers && (
        <form
          className="mt-5 rounded-xl bg-white/[0.03] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate();
          }}
        >
          <label htmlFor="invite-phone" className="mb-1 block text-sm font-semibold">
            {t('invitePhone')}
          </label>
          <p id="invite-phone-hint" className="mb-2 text-xs text-fg-3">
            {t('invitePhoneHint')}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="flex h-11 flex-1 items-center rounded-xl border border-white/10 bg-bg focus-within:border-accent">
              <span className="pl-3 text-fg-2">+998</span>
              <input
                id="invite-phone"
                inputMode="numeric"
                autoComplete="off"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, '').slice(0, 12))}
                aria-describedby="invite-phone-hint"
                className="h-full min-w-0 flex-1 bg-transparent px-2 text-[15px] focus:outline-none"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              loading={invite.isPending}
              disabled={phone !== '' && phone.replace(/\D/g, '').length !== 9}
            >
              <UserPlus className="size-4" aria-hidden />
              {t('inviteCreate')}
            </Button>
          </div>
          {link && (
            <div role="status" className="mt-4">
              <p className="text-sm text-fg-2">{t('inviteLink', { date: date(link.expiresAt) })}</p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  readOnly
                  value={link.url}
                  aria-label={t('invite')}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-bg px-3 text-sm text-fg-2"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(link.url)
                      .then(() => toast({ message: tc('copied') }))
                  }
                >
                  <Copy className="size-4" aria-hidden />
                  {tc('copy')}
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
    </Card>
  );
}

function MemberRow({ m, onRemove }: { m: SubscriptionMemberView; onRemove(): void }) {
  const t = useTranslations('billing.account');
  const date = useDate();
  const label = m.displayName ?? m.invitePhoneMasked ?? '—';
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-fg-2"
        >
          <Users className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium">{label}</p>
          <p className="text-xs text-fg-3">
            {m.role === 'owner'
              ? t('owner')
              : m.status === 'invited'
                ? `${t('invited')} · ${date(m.inviteExpiresAt)}`
                : date(m.joinedAt)}
          </p>
        </div>
      </div>
      {m.role !== 'owner' && (
        <Button
          size="sm"
          variant="ghost"
          onClick={onRemove}
          aria-label={`${t('remove')}: ${label}`}
        >
          {t('remove')}
        </Button>
      )}
    </li>
  );
}

function PaymentMethods({ me }: { me: BillingMe }) {
  const t = useTranslations('billing.account');
  const tp = useTranslations('billing.providers');
  const qc = useQueryClient();
  const errorText = useErrorText();
  const providerLabel = (c: PaymentMethodView) =>
    (CHECKOUT_PROVIDERS as readonly string[]).includes(c.provider)
      ? tp(c.provider as CheckoutProvider)
      : c.provider;
  const add = useMutation({
    mutationFn: () => billingApi().startCardBind(me.paymentMethods.length === 0),
    onSuccess: (r) => {
      if (isSafeRedirect(r.redirectUrl)) window.location.assign(r.redirectUrl);
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  const action = useMutation({
    mutationFn: async ({ id, kind }: { id: string; kind: 'default' | 'remove' }): Promise<void> => {
      if (kind === 'default') await billingApi().setDefaultCard(id);
      else await billingApi().removeCard(id);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['billing'] }),
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  return (
    <Card
      title={t('paymentMethods')}
      action={
        <Button size="sm" variant="outline" onClick={() => add.mutate()} loading={add.isPending}>
          <Plus className="size-4" aria-hidden />
          {t('addCard')}
        </Button>
      }
    >
      {me.paymentMethods.length === 0 ? (
        <p className="text-sm text-fg-2">{t('noCards')}</p>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {me.paymentMethods.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="inline-flex h-9 w-12 items-center justify-center rounded-md bg-white/[0.06] text-fg-2"
                >
                  <CreditCard className="size-5" />
                </span>
                <div>
                  <p className="font-medium">
                    <span className="uppercase">{c.brand ?? providerLabel(c)}</span> ••••{' '}
                    {c.last4 ?? '••••'}
                  </p>
                  <p className="text-xs text-fg-3">
                    {providerLabel(c)}
                    {c.expMonth && c.expYear
                      ? ` · ${String(c.expMonth).padStart(2, '0')}/${String(c.expYear).slice(-2)}`
                      : ''}
                  </p>
                </div>
                {c.isDefault && <StatusPill tone="gold">{t('cardDefault')}</StatusPill>}
              </div>
              <div className="flex gap-1">
                {!c.isDefault && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => action.mutate({ id: c.id, kind: 'default' })}
                  >
                    {t('makeDefault')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    window.confirm(t('removeCardConfirm')) &&
                    action.mutate({ id: c.id, kind: 'remove' })
                  }
                >
                  {t('removeCard')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 flex items-start gap-2 text-xs text-fg-3">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('addCardNote')}
      </p>
    </Card>
  );
}

function History() {
  const t = useTranslations('billing.account');
  const tc = useTranslations('billing.common');
  const tp = useTranslations('billing.providers');
  const money = useMoney();
  const date = useDate();
  const q = useInfiniteQuery({
    queryKey: ['billing', 'payments'],
    queryFn: ({ pageParam }) => billingApi().payments(pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Card title={t('history')}>
      {q.isPending ? (
        <div className="h-20 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : items.length === 0 ? (
        <p className="text-sm text-fg-2">{t('noPayments')}</p>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {items.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">{tc('sum', { amount: money(p.amountMinor) })}</p>
                <p className="text-xs text-fg-3">
                  {date(p.paidAt ?? p.createdAt)} ·{' '}
                  {p.provider === 'card' ||
                  p.provider === 'payme' ||
                  p.provider === 'click' ||
                  p.provider === 'uzum'
                    ? tp(p.provider)
                    : p.provider}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <StatusPill
                  tone={
                    p.status === 'succeeded'
                      ? 'green'
                      : p.status === 'failed' || p.status === 'canceled'
                        ? 'red'
                        : 'muted'
                  }
                >
                  {t(`paymentStatus.${p.status}`)}
                </StatusPill>
                {p.receiptUrl && /^https:\/\//.test(p.receiptUrl) && (
                  <a
                    href={p.receiptUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm text-fg-2 hover:text-fg"
                  >
                    <Receipt className="size-4" aria-hidden />
                    {t('receipt')}
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <Button
          size="sm"
          variant="ghost"
          className="mt-3"
          onClick={() => void q.fetchNextPage()}
          loading={q.isFetchingNextPage}
        >
          {t('loadMore')}
        </Button>
      )}
    </Card>
  );
}
