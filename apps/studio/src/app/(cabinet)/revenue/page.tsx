'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Info, Landmark, Lock, Sparkles, Wallet } from 'lucide-react';
import type { PayoutRequestInfo, RevenueStatement } from '@zornavo/shared';
import { Button, Callout, Card, CardBody, CardHeader, DataTable, EmptyState, Field, Input, KpiCard, PageHeader, StatusBadge, downloadCsv, formatDate, formatDateTime, formatNumber, formatPercent, formatUzs, toast, type Column } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { payoutBlock } from '@/lib/api-gaps';
import { useSession } from '@/components/session';
import { PublisherBadge, PublisherFilter } from '@/components/publisher';
import { revenueScopes } from '@/lib/permissions';

export default function RevenuePage() {
  const { t, locale } = useT();
  const { mode, can, ctx, permCtx } = useSession();
  const api = getApi();
  const allowed = can('revenue.view');
  const [publisher, setPublisher] = useState<string>('all');
  const multi = mode === 'artist' && revenueScopes(permCtx).length > 2;
  const q = useQuery({ queryKey: ['statements', mode, publisher], queryFn: () => api.statements(mode, mode === 'artist' ? publisher : undefined), enabled: allowed });
  // Daromadni ko'rsatishga ruxsat bermagan leyblar — foydalanuvchiga nega ko'rinmasligini tushuntiramiz
  const hiddenLabels = mode === 'artist' ? (ctx.artist?.labels ?? []).filter((m) => !m.permissions.canViewRevenue).map((m) => m.labelName) : [];
  const canPayout = can('payout.request');
  const bank = useQuery({ queryKey: ['bank'], queryFn: () => api.bankDetails(), enabled: allowed && (can('bank.edit') || canPayout) });
  // Balans va to'lov so'rovlari — faqat pul egasi (mustaqil san'atkor yoki leybl egasi); leybl relizlari daromadi leybl orqali.
  const balance = useQuery({ queryKey: ['payout-balance', mode], queryFn: () => api.payoutBalance(), enabled: allowed && canPayout });
  const requests = useQuery({ queryKey: ['payout-requests', mode], queryFn: () => api.payoutRequests(), enabled: allowed && canPayout });
  const qc = useQueryClient();
  const [amount, setAmount] = useState('');
  useEffect(() => {
    if (balance.data && !amount && balance.data.availableUzs >= balance.data.minPayoutUzs) setAmount(String(Math.floor(balance.data.availableUzs)));
  }, [balance.data, amount]);
  const block = payoutBlock({ canRequest: canPayout, balance: balance.data, accountStatus: bank.data?.status ?? null });
  const amountNum = Number(amount.replace(/\s/g, ''));
  const amountOk = !!balance.data && Number.isInteger(amountNum) && amountNum >= balance.data.minPayoutUzs && amountNum <= balance.data.availableUzs;
  const request = useMutation({
    mutationFn: () => api.requestPayout(amountNum),
    onSuccess: () => {
      toast.success(t('payoutX.requested'));
      setAmount('');
      void qc.invalidateQueries({ queryKey: ['payout-balance'] });
      void qc.invalidateQueries({ queryKey: ['payout-requests'] });
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const periodLabel = (p: string) => formatDate(`${p}-01`, locale, { month: 'long', year: 'numeric' });

  if (!allowed) {
    return (
      <>
        <PageHeader title={t('revenue.title')} />
        <Card>
          <EmptyState icon={<Lock />} title={t('revenue.title')} description={t('revenue.noAccess')} />
        </Card>
      </>
    );
  }

  const columns: Column<RevenueStatement>[] = [
    { id: 'period', header: t('revenue.period'), primary: true, cell: (r) => <span className="whitespace-nowrap font-medium capitalize text-fg">{periodLabel(r.period)}</span>, sortValue: (r) => r.period },
    ...(multi ? [{ id: 'publisher', header: t('publisher.column'), cell: (r: RevenueStatement) => <PublisherBadge labelName={r.labelName} />, sortValue: (r: RevenueStatement) => r.labelName ?? '' } satisfies Column<RevenueStatement>] : []),
    { id: 'streams', header: t('revenue.countedStreams'), align: 'right', cell: (r) => formatNumber(r.countedStreams, locale), sortValue: (r) => r.countedStreams },
    { id: 'share', header: t('revenue.share'), align: 'right', cell: (r) => formatPercent(r.countedStreams / r.totalPlatformStreams, locale, 3), hideOnMobile: true },
    { id: 'gross', header: t('revenue.gross'), align: 'right', cell: (r) => formatUzs(r.grossUzs, locale) },
    { id: 'net', header: t('revenue.net'), align: 'right', cell: (r) => <span className="font-semibold text-fg">{formatUzs(r.netUzs, locale)}</span> },
    { id: 'status', header: t('revenue.status'), cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const total = q.data?.reduce((s, r) => s + r.countedStreams, 0) ?? 0;
  const payoutColumns: Column<PayoutRequestInfo>[] = [
    { id: 'date', header: t('payoutX.colDate'), primary: true, cell: (r) => formatDateTime(r.createdAt, locale), sortValue: (r) => r.createdAt },
    { id: 'amount', header: t('revenue.amount'), align: 'right', cell: (r) => <span className="font-semibold text-fg">{formatUzs(r.amountUzs, locale)}</span>, sortValue: (r) => r.amountUzs },
    { id: 'account', header: t('payoutX.colAccount'), cell: (r) => <span className="tabular">{r.accountMasked}</span>, hideOnMobile: true },
    { id: 'status', header: t('revenue.status'), cell: (r) => <span className="flex flex-col items-start gap-1"><StatusBadge status={r.status} label={t(`payoutX.status.${r.status}`)} />{r.rejectionReason && <span className="text-xs text-red-300">{r.rejectionReason}</span>}</span> },
  ];

  return (
    <>
      <PageHeader title={t('revenue.title')} description={t('revenue.subtitle')} actions={multi && <PublisherFilter value={publisher} onChange={setPublisher} scopes={revenueScopes(permCtx)} />} />
      <Callout tone="accent" icon={<Sparkles />} title={t('revenue.freeTitle')} className="mb-6">
        {t('revenue.freeBody')}
      </Callout>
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
          hint={canPayout ? (balance.data?.heldUzs ? t('payoutX.held', { amount: formatUzs(balance.data.heldUzs, locale) }) : t('payoutX.available')) : t('publisher.payoutViaLabel')}
          loading={canPayout && balance.isLoading}
        />
        <KpiCard label={t('revenue.countedStreams')} value={total} icon={<Info />} hint={`6 ${t('common.month').toLowerCase()}`} loading={q.isLoading} />
        <KpiCard label={t('payoutX.pending')} value={balance.data?.pendingPayoutUzs ?? 0} format={(v) => formatUzs(v, locale)} icon={<Landmark />} hint={t('payoutX.pendingHint')} loading={canPayout && balance.isLoading} />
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
              <Button variant="secondary" size="sm" disabled={!q.data} onClick={() => downloadCsv('zornavo-revenue.csv', [['period', 'publisher', 'counted_streams', 'gross_uzs', 'net_uzs', 'status'], ...(q.data ?? []).map((r) => [r.period, r.labelName ?? 'independent', r.countedStreams, r.grossUzs, r.netUzs, r.status])])}>
                <Download /> {t('common.exportCsv')}
              </Button>
            }
          />
          {canPayout && (
            <div className="mt-6">
              <h2 className="mb-3 text-base font-semibold text-fg">{t('payoutX.historyTitle')}</h2>
              <DataTable
                label={t('payoutX.historyTitle')}
                rows={requests.data}
                loading={requests.isLoading}
                error={requests.error}
                onRetry={() => requests.refetch()}
                getRowId={(r) => r.id}
                columns={payoutColumns}
                empty={<EmptyState icon={<Wallet />} title={t('payoutX.historyEmpty')} />}
              />
            </div>
          )}
          <Card className="mt-4">
            <CardBody className="flex gap-3 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
              <div>
                <p className="font-semibold text-fg">{t('revenue.howItWorks')}</p>
                <p className="mt-1 text-fg-muted">{t('revenue.formula')}</p>
              </div>
            </CardBody>
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t('revenue.payoutTitle')} description={balance.data ? t('revenue.payoutBody', { min: formatUzs(balance.data.minPayoutUzs, locale) }) : undefined} />
            <CardBody>
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!block && amountOk) request.mutate();
                }}
              >
                <fieldset disabled={!!block} className="flex flex-col gap-4 disabled:opacity-60">
                  <Field
                    label={t('revenue.amount')}
                    hint={balance.data ? t('payoutX.range', { min: formatUzs(balance.data.minPayoutUzs, locale), max: formatUzs(balance.data.availableUzs, locale) }) : undefined}
                    error={amount && !amountOk && !block ? t('payoutX.amountInvalid') : undefined}
                  >
                    <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} placeholder="0" />
                  </Field>
                  {bank.data && (
                    <p className="text-sm text-fg-muted">
                      {t('payoutX.toAccount', { account: `${bank.data.bankName} ${bank.data.accountMasked}`.trim() })}
                    </p>
                  )}
                  <Button type="submit" disabled={!!block || !amountOk} loading={request.isPending}>{t('revenue.requestPayout')}</Button>
                </fieldset>
              </form>
              {block && <p className="mt-3 text-xs text-fg-subtle" role="status">{t(`payoutX.block.${block}`)}</p>}
              {(block === 'noAccount' || block === 'accountRejected') && can('bank.edit') && (
                <Button variant="link" size="sm" className="mt-1 h-auto px-0" asChild>
                  <Link href="/settings?tab=payout">{t('revenue.manageBank')}</Link>
                </Button>
              )}
              {multi && <p className="mt-1 text-xs text-fg-subtle">{t('publisher.payoutViaLabel')}</p>}
            </CardBody>
          </Card>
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
