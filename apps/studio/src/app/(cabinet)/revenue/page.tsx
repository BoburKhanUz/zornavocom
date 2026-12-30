'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Info, Landmark, Lock, Sparkles, Wallet } from 'lucide-react';
import type { RevenueStatement } from '@zornavo/shared';
import {
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  Field,
  Input,
  KpiCard,
  PageHeader,
  StatusBadge,
  downloadCsv,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatUzs,
  toast,
  useStepUp,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { PublisherBadge, PublisherFilter } from '@/components/publisher';
import { revenueScopes } from '@/lib/permissions';
import { payoutBlock } from '@/lib/api-gaps';
import { PayoutBlockNotice } from '@/components/payout-block';
import { LabelArtistRevenueCard } from '@/components/label-artist-revenue';

export default function RevenuePage() {
  const { t, locale } = useT();
  const { mode, can, ctx, permCtx } = useSession();
  const api = getApi();
  const allowed = can('revenue.view');
  const [publisher, setPublisher] = useState<string>('all');
  const multi = mode === 'artist' && revenueScopes(permCtx).length > 2;
  const q = useQuery({
    queryKey: ['statements', mode, publisher],
    queryFn: () => api.statements(mode, mode === 'artist' ? publisher : undefined),
    enabled: allowed,
  });
  // Daromadni ko'rsatishga ruxsat bermagan leyblar — foydalanuvchiga nega ko'rinmasligini tushuntiramiz
  const hiddenLabels =
    mode === 'artist'
      ? (ctx.artist?.labels ?? [])
          .filter((m) => !m.permissions.canViewRevenue)
          .map((m) => m.labelName)
      : [];
  const bank = useQuery({
    queryKey: ['bank'],
    queryFn: () => api.bankDetails(),
    enabled: allowed && can('bank.edit'),
  });
  const share = useQuery({
    queryKey: ['platform-share', mode],
    queryFn: () => api.platformShare(mode),
    enabled: allowed,
  });
  const freeMode = useQuery({
    queryKey: ['platform-free-mode'],
    queryFn: () => api.platformFreeMode(),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });
  const balance = useQuery({
    queryKey: ['payout-balance', mode],
    queryFn: () => api.payoutBalance(),
    enabled: allowed && can('payout.request'),
  });
  const periodLabel = (p: string) =>
    formatDate(`${p}-01`, locale, { month: 'long', year: 'numeric' });

  if (!allowed) {
    return (
      <>
        <PageHeader title={t('revenue.title')} />
        <Card>
          <EmptyState
            icon={<Lock />}
            title={t('revenue.title')}
            description={t('revenue.noAccess')}
          />
        </Card>
      </>
    );
  }

  const columns: Column<RevenueStatement>[] = [
    {
      id: 'period',
      header: t('revenue.period'),
      primary: true,
      cell: (r) => (
        <span className="whitespace-nowrap font-medium capitalize text-fg">
          {periodLabel(r.period)}
        </span>
      ),
      sortValue: (r) => r.period,
    },
    ...(multi
      ? [
          {
            id: 'publisher',
            header: t('publisher.column'),
            cell: (r: RevenueStatement) => <PublisherBadge labelName={r.labelName} />,
            sortValue: (r: RevenueStatement) => r.labelName ?? '',
          } satisfies Column<RevenueStatement>,
        ]
      : []),
    {
      id: 'streams',
      header: t('revenue.countedStreams'),
      align: 'right',
      cell: (r) => formatNumber(r.countedStreams, locale),
      sortValue: (r) => r.countedStreams,
    },
    {
      id: 'share',
      header: t('revenue.share'),
      align: 'right',
      cell: (r) => formatPercent(r.countedStreams / r.totalPlatformStreams, locale, 3),
      hideOnMobile: true,
    },
    {
      id: 'gross',
      header: t('revenue.gross'),
      align: 'right',
      cell: (r) => formatUzs(r.grossUzs, locale),
    },
    {
      id: 'platformShare',
      header: t('revenue.platformShare'),
      align: 'right',
      cell: (r) => (r.platformSharePercent === null ? '—' : `${r.platformSharePercent}%`),
      hideOnMobile: true,
    },
    {
      id: 'net',
      header: t('revenue.net'),
      align: 'right',
      cell: (r) => <span className="font-semibold text-fg">{formatUzs(r.netUzs, locale)}</span>,
    },
    { id: 'status', header: t('revenue.status'), cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const total = q.data?.reduce((s, r) => s + r.countedStreams, 0) ?? 0;

  return (
    <>
      <PageHeader
        title={t('revenue.title')}
        description={t('revenue.subtitle')}
        actions={
          multi && (
            <PublisherFilter
              value={publisher}
              onChange={setPublisher}
              scopes={revenueScopes(permCtx)}
            />
          )
        }
      />
      {freeMode.data === true && (
        <Callout tone="accent" icon={<Sparkles />} title={t('revenue.freeTitle')} className="mb-6">
          {t('revenue.freeBody')}
        </Callout>
      )}
      {share.data?.upcoming.map((s) => (
        <Callout key={s.month} tone="info" icon={<Info />} className="mb-6">
          {t('revenue.shareUpcoming', {
            date: formatDate(`${s.month}-01`, locale),
            percent: s.shareBps / 100,
          })}
        </Callout>
      ))}
      {hiddenLabels.length > 0 && (
        <Callout tone="info" icon={<Lock />} className="mb-6">
          {t('publisher.revenueHiddenLabels', { labels: hiddenLabels.join(', ') })}
        </Callout>
      )}
      <div className="grid gap-3 sm:grid-cols-3 lg:gap-4">
        <KpiCard
          label={t('revenue.balance')}
          value={balance.data?.availableUzs ?? 0}
          format={(v) => formatUzs(v, locale)}
          icon={<Wallet />}
          hint={
            balance.data
              ? t('revenue.minAmount', { min: formatUzs(balance.data.minPayoutUzs, locale) })
              : undefined
          }
          loading={q.isLoading || balance.isLoading}
        />
        <KpiCard
          label={t('revenue.countedStreams')}
          value={total}
          icon={<Info />}
          hint={`6 ${t('common.month').toLowerCase()}`}
          loading={q.isLoading}
        />
        <KpiCard
          label={t('revenue.net')}
          value={0}
          format={(v) => formatUzs(v, locale)}
          icon={<Landmark />}
          hint={t('revenue.payoutDisabled')}
          loading={q.isLoading}
        />
      </div>
      <div className="mt-6 grid gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <h2 className="mb-3 text-base font-semibold text-fg">{t('revenue.statements')}</h2>
          <DataTable
            label={t('revenue.statements')}
            rows={q.data}
            loading={q.isLoading}
            error={q.error}
            onRetry={() => q.refetch()}
            columns={columns}
            getRowId={(r) => `${r.labelId ?? 'independent'}-${r.period}`}
            toolbar={
              <Button
                variant="secondary"
                size="sm"
                disabled={!q.data}
                onClick={() =>
                  downloadCsv('zornavo-revenue.csv', [
                    [
                      'period',
                      'publisher',
                      'counted_streams',
                      'gross_uzs',
                      'platform_share_percent',
                      'net_uzs',
                      'status',
                    ],
                    ...(q.data ?? []).map((r) => [
                      r.period,
                      r.labelName ?? 'independent',
                      r.countedStreams,
                      r.grossUzs,
                      r.platformSharePercent ?? '',
                      r.netUzs,
                      r.status,
                    ]),
                  ])
                }
              >
                <Download /> {t('common.exportCsv')}
              </Button>
            }
          />
          {mode === 'label' && <LabelArtistRevenueCard />}
          <Card className="mt-4">
            <CardBody className="flex gap-3 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
              <div>
                <p className="font-semibold text-fg">{t('revenue.howItWorks')}</p>
                <p className="mt-1 text-fg-muted">{t('revenue.formula')}</p>
                {share.data && (
                  <p className="mt-1 text-fg-muted">
                    {t('revenue.shareNow', { percent: share.data.currentBps / 100 })}
                  </p>
                )}
              </div>
            </CardBody>
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          {can('payout.request') ? (
            <PayoutCard bank={bank.data} bankLoading={bank.isLoading} canRequest multi={multi} />
          ) : (
            <Card>
              <CardHeader title={t('revenue.payoutTitle')} />
              <CardBody>
                <p className="text-sm text-fg-muted">{t('settings.bankLocked')}</p>
              </CardBody>
            </Card>
          )}
          {can('bank.edit') && (
            <Card>
              <CardHeader title={t('revenue.bankOnFile')} />
              <CardBody className="flex flex-col gap-3">
                {bank.data ? (
                  <div className="rounded-lg border border-line p-3 text-sm">
                    <p className="font-medium text-fg">{bank.data.bankName}</p>
                    <p className="tabular text-fg-muted">{bank.data.accountMasked}</p>
                  </div>
                ) : (
                  <p className="text-sm text-fg-muted">{t('settings.noBank')}</p>
                )}
                <Button variant="secondary" asChild>
                  <Link href="/settings?tab=payout">{t('revenue.manageBank')}</Link>
                </Button>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

const OPEN_STATUSES = new Set(['pending', 'approved', 'processing']);

/** Chiqarib olish so'rovi: balans va minimal summa API'dan (settings: payout_min_amount_minor), yuborish — step-up bilan. */
type PayoutCardProps = {
  bank: { status?: string | null; rejectionReason?: string | null } | null | undefined;
  bankLoading: boolean;
  canRequest: boolean;
  multi: boolean;
};

function PayoutCard({ bank, bankLoading, canRequest, multi }: PayoutCardProps) {
  const { t, locale } = useT();
  const { mode } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const balance = useQuery({
    queryKey: ['payout-balance', mode],
    queryFn: () => api.payoutBalance(),
  });
  // I-1: ochiq so'rov bo'lsa holat (tasdiq → to'lanmoqda → to'landi / rad) har daqiqada yangilanadi.
  const requests = useQuery({
    queryKey: ['payout-requests', mode],
    queryFn: () => api.payoutRequests(),
    refetchInterval: (q) =>
      q.state.data?.some((r) => OPEN_STATUSES.has(r.status)) ? 60_000 : false,
  });
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const value = Number(amount.replace(/\s/g, ''));
  const min = balance.data?.minPayoutUzs ?? 0;
  const available = balance.data?.availableUzs ?? 0;
  const submit = useMutation({
    mutationFn: (amountUzs: number) => api.requestPayout(amountUzs),
    onSuccess: () => {
      setAmount('');
      setError(null);
      toast.success(t('revenue.requestSent'));
      void qc.invalidateQueries({ queryKey: ['payout-balance'] });
      void qc.invalidateQueries({ queryKey: ['payout-requests'] });
    },
    onError: (e) => setError(errorMessage(t, e)),
  });
  // Nega so'rov yuborib bo'lmasligi (api-gaps). Rekvizit/balans yuklanayotganda blok ko'rsatilmaydi (miltillamasin).
  const block = bankLoading
    ? null
    : payoutBlock({
        canRequest,
        balance: balance.data,
        accountStatus: bank ? (bank.status ?? 'pending_verification') : null,
      });
  const shownBlock = block === 'belowMinimum' && !balance.data ? null : block;
  const onSubmit = async () => {
    setError(null);
    if (!Number.isInteger(value) || value <= 0) return setError(t('validation.number'));
    if (value < min) return setError(t('revenue.minAmount', { min: formatUzs(min, locale) }));
    if (value > available) return setError(t('apiErrors.INSUFFICIENT_BALANCE'));
    if (await stepUp('payout.request')) submit.mutate(value);
  };
  return (
    <Card data-testid="payout-card">
      <CardHeader
        title={t('revenue.payoutTitle')}
        description={
          balance.data ? t('revenue.payoutBody', { min: formatUzs(min, locale) }) : undefined
        }
      />
      <CardBody className="flex flex-col gap-4">
        <p className="text-sm text-fg-muted">
          {t('revenue.available', { amount: formatUzs(available, locale) })}
        </p>
        {shownBlock && (
          <PayoutBlockNotice
            block={shownBlock}
            rejectionReason={bank?.rejectionReason}
            min={formatUzs(min, locale)}
          />
        )}
        {bank && (shownBlock === null || shownBlock === 'belowMinimum') && (
          <form
            className="flex flex-col gap-3"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void onSubmit();
            }}
          >
            <Field label={t('revenue.amount')} error={error ?? undefined}>
              <Input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="numeric"
                className="tabular"
              />
            </Field>
            <Button
              type="submit"
              loading={submit.isPending}
              disabled={!balance.data || block !== null}
            >
              {t('revenue.requestPayout')}
            </Button>
          </form>
        )}
        {multi && <p className="text-xs text-fg-subtle">{t('publisher.payoutViaLabel')}</p>}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">{t('revenue.requestsTitle')}</h3>
          {requests.data?.length ? (
            <ul className="flex flex-col gap-2" data-testid="payout-requests">
              {requests.data.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line p-2.5 text-sm"
                  data-status={r.status}
                >
                  <div className="min-w-0">
                    <p className="tabular font-medium text-fg">{formatUzs(r.amountUzs, locale)}</p>
                    <p className="text-xs text-fg-subtle">
                      {r.accountMasked} · {formatDateTime(r.createdAt, locale)}
                    </p>
                    {r.status === 'processing' && (
                      <p className="text-xs text-fg-muted">{t('revenue.requestProcessing')}</p>
                    )}
                    {r.status === 'paid' && r.paidAt && (
                      <p className="text-xs text-success">
                        {t('revenue.requestPaid', {
                          date: formatDateTime(r.paidAt, locale),
                          ref: r.paymentReference ?? '—',
                        })}
                      </p>
                    )}
                    {(r.status === 'rejected' || r.status === 'failed') && r.rejectionReason && (
                      <p className="text-xs text-danger">
                        {t('revenue.requestReason', { reason: r.rejectionReason })}
                      </p>
                    )}
                  </div>
                  <StatusBadge status={r.status} label={t(`revenue.requestStatus.${r.status}`)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-fg-subtle">{t('revenue.noRequests')}</p>
          )}
          {requests.data?.some((r) => OPEN_STATUSES.has(r.status)) && (
            <p className="mt-2 text-xs text-fg-subtle">{t('revenue.requestReview')}</p>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
