'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CreditCard, Gift, RotateCcw, TrendingDown, Users, Wallet } from 'lucide-react';
import {
  Badge,
  BarList,
  Card,
  CardBody,
  CardHeader,
  ChartSkeleton,
  DonutChart,
  ErrorState,
  KpiCard,
  PageHeader,
  Segmented,
  SimpleBarChart,
  Skeleton,
  StatusBadge,
  formatCompact,
  formatDateTime,
  formatPercent,
  formatUzs,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';
import { minorToUzs, opsApi } from '@/lib/api-ext/ops';

const PROVIDER_LABEL: Record<string, string> = {
  click: 'Click',
  payme: 'Payme',
  uzum: 'Uzum',
  card: 'Uzcard/Humo',
  app_store: 'App Store',
  google_play: 'Google Play',
};

/** Moliya paneli: tushum, MRR, ARPU, obunalar, churn, provayder va tarif kesimi (`GET /admin/finance/overview`). */
export default function FinancePage() {
  const { t, locale } = useT();
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const q = useQuery({
    queryKey: ['finance-overview', days],
    queryFn: () => opsApi().financeOverview(Number(days)),
  });
  const tx = useResource('transactions');
  const refunds = (tx.data ?? []).filter((x) => x.status === 'refunded').slice(0, 10);
  const o = q.data;
  const revenue = (o?.series ?? []).map((p) => ({
    day: `${p.date.slice(8, 10)}.${p.date.slice(5, 7)}`,
    revenue: minorToUzs(p.revenueMinor),
  }));
  return (
    <>
      <PageHeader
        title={t('finance.title')}
        description={t('finance.subtitle')}
        actions={
          <Segmented
            size="sm"
            label={t('xFinance.period')}
            value={days}
            onChange={setDays}
            options={[
              { value: '7', label: t('xFinance.days', { n: 7 }) },
              { value: '30', label: t('xFinance.days', { n: 30 }) },
              { value: '90', label: t('xFinance.days', { n: 90 }) },
            ]}
          />
        }
      />
      {o?.allFree && (
        <Card className="mb-4 border-accent/30 bg-accent/[0.04]">
          <CardBody className="flex items-center gap-3 text-sm text-fg-muted">
            <Gift className="size-5 shrink-0 text-accent" /> {t('xFinance.allFreeActive')}
          </CardBody>
        </Card>
      )}
      {q.isError ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <KpiCard
              label={t('xFinance.revenue')}
              value={minorToUzs(o?.revenueMinor)}
              loading={!o}
              icon={<Wallet />}
              format={(v) => formatUzs(v, locale)}
              hint={
                o
                  ? `${t('xFinance.refunds')}: ${formatUzs(minorToUzs(o.refundsMinor), locale)}`
                  : undefined
              }
            />
            <KpiCard
              label={t('finance.mrr')}
              value={minorToUzs(o?.mrrMinor)}
              loading={!o}
              icon={<CreditCard />}
              format={(v) => formatUzs(v, locale)}
              hint={
                o
                  ? `${t('finance.arpu')}: ${formatUzs(minorToUzs(o.arpuMinor), locale)}`
                  : undefined
              }
            />
            <KpiCard
              label={t('finance.subs')}
              value={o?.activeSubscriptions ?? 0}
              loading={!o}
              icon={<Users />}
              format={(v) => formatCompact(v, locale)}
              hint={o ? `+${o.newSubscriptions} / −${o.canceledSubscriptions}` : undefined}
            />
            <KpiCard
              label={t('finance.churn')}
              value={o?.churnRate ?? 0}
              loading={!o}
              icon={<TrendingDown />}
              format={(v) => formatPercent(v, locale)}
              hint={
                o
                  ? `${t('xFinance.failedRate')}: ${formatPercent(o.failedPaymentRate, locale)}`
                  : undefined
              }
            />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <Card>
              <CardHeader title={t('finance.revenueChart')} />
              <CardBody>
                {!o ? (
                  <ChartSkeleton />
                ) : revenue.length ? (
                  <SimpleBarChart
                    data={revenue}
                    xKey="day"
                    yKey="revenue"
                    label={t('finance.revenueChart')}
                    valueFormat={(v) => formatCompact(v, locale)}
                    highlightIndex={revenue.length - 1}
                  />
                ) : (
                  <p className="py-16 text-center text-sm text-fg-subtle">
                    {t('xFinance.noRevenue')}
                  </p>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t('finance.byProvider')} />
              <CardBody>
                {!o ? (
                  <Skeleton className="h-60" />
                ) : !o.byProvider.length ? (
                  <p className="py-16 text-center text-sm text-fg-subtle">
                    {t('xFinance.noRevenue')}
                  </p>
                ) : (
                  <DonutChart
                    items={o.byProvider.map((p) => ({
                      label:
                        p.provider === 'promo'
                          ? t('xFinance.providerPromo')
                          : p.provider === 'manual'
                            ? t('xFinance.providerManual')
                            : (PROVIDER_LABEL[p.provider] ?? p.provider),
                      value: minorToUzs(p.revenueMinor),
                    }))}
                    title={t('finance.byProvider')}
                    valueFormat={(v) => formatUzs(v, locale)}
                  />
                )}
              </CardBody>
            </Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t('xFinance.byPlan')} />
              <CardBody>
                {!o ? (
                  <Skeleton className="h-40" />
                ) : o.byPlan.length ? (
                  <BarList
                    items={o.byPlan.map((p) => ({
                      label: t(`plans.names.${p.plan as 'duo'}`),
                      value: p.active,
                      hint: <Badge>{formatUzs(minorToUzs(p.mrrMinor), locale)}</Badge>,
                    }))}
                    valueFormat={(v) => formatCompact(v, locale)}
                  />
                ) : (
                  <p className="text-sm text-fg-subtle">{t('common.noResults')}</p>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <RotateCcw className="size-4 text-fg-subtle" /> {t('finance.refunds')}
                  </span>
                }
              />
              <ul className="divide-y divide-line">
                {refunds.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                    <span className="flex-1 text-fg">{x.userName}</span>
                    <span className="tabular text-fg">{formatUzs(x.amountUzs, locale)}</span>
                    <span className="text-fg-subtle">{formatDateTime(x.createdAt, locale)}</span>
                    <StatusBadge status={x.status} />
                  </li>
                ))}
                {tx.data && !refunds.length && (
                  <li className="px-5 py-4 text-sm text-fg-subtle">{t('xFinance.noRefunds')}</li>
                )}
              </ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
