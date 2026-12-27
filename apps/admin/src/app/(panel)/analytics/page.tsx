'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Radio, Search, SearchX, Smartphone, Users } from 'lucide-react';
import {
  BarList,
  Card,
  CardBody,
  CardHeader,
  ChartSkeleton,
  DonutChart,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHeader,
  Segmented,
  Skeleton,
  TimeSeriesChart,
  cn,
  formatCompact,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi } from '@/lib/api-ext/ops';
import { heatCell } from '@/lib/heatmap';

export default function AnalyticsPage() {
  const { t, locale } = useT();
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const q = useQuery({
    queryKey: ['analytics', days],
    queryFn: () => opsApi().analytics(Number(days)),
    staleTime: 60_000,
  });
  const header = (
    <PageHeader
      title={t('analytics.title')}
      description={
        q.data
          ? `${t('analytics.subtitle')} · ${formatDateTime(q.data.generatedAt, locale)}`
          : t('analytics.subtitle')
      }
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
  );
  if (q.isError)
    return (
      <>
        {header}
        <ErrorState onRetry={() => void q.refetch()} />
      </>
    );
  if (!q.data)
    return (
      <>
        {header}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <ChartSkeleton className="mt-4" />
      </>
    );
  const analytics = q.data;
  const zero = { date: '', dau: 0, wau: 0, mau: 0 };
  const last = analytics.dau.at(-1) ?? zero;
  const prev = analytics.dau.at(-8) ?? analytics.dau[0] ?? zero;
  const funnelMax = analytics.funnel[0]?.value || 1;
  const empty = <p className="py-6 text-center text-sm text-fg-subtle">{t('common.noResults')}</p>;
  return (
    <>
      {header}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-4">
        <KpiCard
          label={t('analytics.realtime')}
          value={analytics.realtime}
          icon={<Radio />}
          hint={t('analytics.listenersNow')}
          format={(v) => formatNumber(v, locale)}
        />
        <KpiCard
          label={t('analytics.dau')}
          value={last.dau}
          previous={prev.dau}
          icon={<Users />}
          format={(v) => formatCompact(v, locale)}
        />
        <KpiCard
          label={t('analytics.wau')}
          value={last.wau}
          previous={prev.wau}
          format={(v) => formatCompact(v, locale)}
        />
        <KpiCard
          label={t('analytics.mau')}
          value={last.mau}
          previous={prev.mau}
          format={(v) => formatCompact(v, locale)}
        />
        <KpiCard
          label={t('analytics.stickiness')}
          value={last.mau ? last.dau / last.mau : 0}
          previous={prev.mau ? prev.dau / prev.mau : undefined}
          format={(v) => formatPercent(v, locale)}
        />
      </div>
      <Card className="mt-4">
        <CardHeader title={t('analytics.usersChart')} />
        <CardBody>
          <TimeSeriesChart
            data={analytics.dau}
            xKey="date"
            series={[
              { key: 'dau', label: 'DAU' },
              { key: 'wau', label: 'WAU' },
              { key: 'mau', label: 'MAU' },
            ]}
            valueFormat={(v) => formatCompact(v, locale)}
            title={t('analytics.usersChart')}
          />
        </CardBody>
      </Card>
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader title={t('analytics.retention')} description={t('analytics.retentionHint')} />
          <CardBody className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-separate border-spacing-1 text-xs">
              <thead>
                <tr className="text-fg-subtle">
                  <th scope="col" className="px-2 py-1 text-left font-medium">
                    {t('analytics.cohort')}
                  </th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">
                    {t('cols.count')}
                  </th>
                  {Array.from({ length: 8 }, (_, w) => (
                    <th key={w} scope="col" className="px-1 py-1 font-medium">
                      {t('analytics.week', { n: w })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!analytics.cohorts.length && (
                  <tr>
                    <td colSpan={10}>
                      <EmptyState title={t('common.noResults')} />
                    </td>
                  </tr>
                )}
                {analytics.cohorts.map((c) => (
                  <tr key={c.cohort}>
                    <th
                      scope="row"
                      className="whitespace-nowrap px-2 py-1 text-left font-medium text-fg-muted"
                    >
                      {formatDate(c.cohort, locale, { day: 'numeric', month: 'short' })}
                    </th>
                    <td className="px-2 py-1 text-right tabular text-fg-muted">
                      {formatNumber(c.size, locale)}
                    </td>
                    {Array.from({ length: 8 }, (_, w) => {
                      const v = c.weeks[w];
                      return (
                        <td
                          key={w}
                          className={cn(
                            'h-8 min-w-12 rounded text-center tabular',
                            v === undefined && 'bg-white/[0.02]',
                          )}
                          style={v === undefined ? undefined : heatCell(v)}
                        >
                          {v === undefined ? '' : `${Math.round(v * 100)}%`}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t('analytics.funnel')} />
          <CardBody>
            <ol className="flex flex-col gap-3">
              {analytics.funnel.map((s, i) => {
                const pct = s.value / funnelMax;
                const prevV = analytics.funnel[i - 1]?.value;
                return (
                  <li key={s.step}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span className="text-fg">
                        {t(`analytics.funnelSteps.${s.step as 'visit'}`)}
                      </span>
                      <span className="tabular text-fg-muted">
                        {formatNumber(s.value, locale)} ·{' '}
                        <span className="text-fg">{formatPercent(pct, locale, 0)}</span>
                        {prevV ? (
                          <span className="ml-1 text-xs text-fg-subtle">
                            (−{formatPercent(1 - s.value / prevV, locale, 0)})
                          </span>
                        ) : null}
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-white/5">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${pct * 100}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          </CardBody>
        </Card>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Search className="size-4 text-fg-subtle" /> {t('analytics.topSearches')}
              </span>
            }
          />
          <CardBody>
            {!analytics.topSearches.length ? (
              empty
            ) : (
              <BarList
                items={analytics.topSearches.map((s) => ({ label: s.query, value: s.count }))}
                valueFormat={(v) => formatCompact(v, locale)}
              />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <SearchX className="size-4 text-fg-subtle" /> {t('analytics.zeroSearches')}
              </span>
            }
            description={t('analytics.zeroHint')}
          />
          <CardBody>
            {!analytics.zeroSearches.length ? (
              empty
            ) : (
              <BarList
                items={analytics.zeroSearches.map((s) => ({ label: s.query, value: s.count }))}
                valueFormat={(v) => formatCompact(v, locale)}
              />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t('analytics.geo')} />
          <CardBody>
            {!analytics.regions.length ? (
              empty
            ) : (
              <BarList
                items={analytics.regions
                  .slice(0, 8)
                  .map((r) => ({ label: r.name, value: r.users }))}
                valueFormat={(v) => formatCompact(v, locale)}
              />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Smartphone className="size-4 text-fg-subtle" /> {t('analytics.platforms')}
              </span>
            }
          />
          <CardBody>
            {!analytics.platforms.length ? (
              empty
            ) : (
              <DonutChart
                items={analytics.platforms}
                title={t('analytics.platforms')}
                valueFormat={(v) => `${v}%`}
              />
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
