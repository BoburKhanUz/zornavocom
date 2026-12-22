'use client';
import { Radio, Search, SearchX, Smartphone, Users } from 'lucide-react';
import { BarList, Card, CardBody, CardHeader, DonutChart, KpiCard, PageHeader, TimeSeriesChart, cn, formatCompact, formatDate, formatNumber, formatPercent } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { analytics } from '@/lib/mock-data';

/** Kogorta katagi: bitta rang (oltin), yorqinlik qiymatga mos. */
function cellStyle(v: number) {
  return { backgroundColor: `rgba(250, 204, 21, ${0.08 + v * 0.75})`, color: v > 0.45 ? '#09090b' : '#e4e4e7' };
}

export default function AnalyticsPage() {
  const { t, locale } = useT();
  const last = analytics.dau.at(-1)!;
  const prev = analytics.dau.at(-8)!;
  const funnelMax = analytics.funnel[0]!.value;
  return (
    <>
      <PageHeader title={t('analytics.title')} description={t('analytics.subtitle')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-4">
        <KpiCard label={t('analytics.realtime')} value={analytics.realtime} icon={<Radio />} hint={t('analytics.listenersNow')} format={(v) => formatNumber(v, locale)} />
        <KpiCard label={t('analytics.dau')} value={last.dau} previous={prev.dau} icon={<Users />} format={(v) => formatCompact(v, locale)} />
        <KpiCard label={t('analytics.wau')} value={last.wau} previous={prev.wau} format={(v) => formatCompact(v, locale)} />
        <KpiCard label={t('analytics.mau')} value={last.mau} previous={prev.mau} format={(v) => formatCompact(v, locale)} />
        <KpiCard label={t('analytics.stickiness')} value={last.dau / last.mau} previous={prev.dau / prev.mau} format={(v) => formatPercent(v, locale)} />
      </div>
      <Card className="mt-4">
        <CardHeader title={t('analytics.usersChart')} />
        <CardBody>
          <TimeSeriesChart data={analytics.dau} xKey="date" series={[{ key: 'dau', label: 'DAU' }, { key: 'wau', label: 'WAU' }, { key: 'mau', label: 'MAU' }]} valueFormat={(v) => formatCompact(v, locale)} title={t('analytics.usersChart')} />
        </CardBody>
      </Card>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title={t('analytics.retention')} description={t('analytics.retentionHint')} />
          <CardBody className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-separate border-spacing-1 text-xs">
              <thead>
                <tr className="text-fg-subtle">
                  <th scope="col" className="px-2 py-1 text-left font-medium">{t('analytics.cohort')}</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">{t('cols.count')}</th>
                  {Array.from({ length: 8 }, (_, w) => <th key={w} scope="col" className="px-1 py-1 font-medium">{t('analytics.week', { n: w })}</th>)}
                </tr>
              </thead>
              <tbody>
                {analytics.cohorts.map((c) => (
                  <tr key={c.cohort}>
                    <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-medium text-fg-muted">{formatDate(c.cohort, locale, { day: 'numeric', month: 'short' })}</th>
                    <td className="px-2 py-1 text-right tabular text-fg-muted">{formatNumber(c.size, locale)}</td>
                    {Array.from({ length: 8 }, (_, w) => {
                      const v = c.weeks[w];
                      return <td key={w} className={cn('h-8 min-w-12 rounded text-center tabular', v === undefined && 'bg-white/[0.02]')} style={v === undefined ? undefined : cellStyle(v)}>{v === undefined ? '' : `${Math.round(v * 100)}%`}</td>;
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
                      <span className="text-fg">{t(`analytics.funnelSteps.${s.step as 'visit'}`)}</span>
                      <span className="tabular text-fg-muted">{formatNumber(s.value, locale)} · <span className="text-fg">{formatPercent(pct, locale, 0)}</span>{prevV && <span className="ml-1 text-xs text-fg-subtle">(−{formatPercent(1 - s.value / prevV, locale, 0)})</span>}</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-white/5"><div className="h-full rounded-full bg-accent" style={{ width: `${pct * 100}%` }} /></div>
                  </li>
                );
              })}
            </ol>
          </CardBody>
        </Card>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Search className="size-4 text-fg-subtle" /> {t('analytics.topSearches')}</span>} />
          <CardBody><BarList items={analytics.topSearches.map((s) => ({ label: s.query, value: s.count }))} valueFormat={(v) => formatCompact(v, locale)} /></CardBody>
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><SearchX className="size-4 text-fg-subtle" /> {t('analytics.zeroSearches')}</span>} description={t('analytics.zeroHint')} />
          <CardBody><BarList items={analytics.zeroSearches.map((s) => ({ label: s.query, value: s.count }))} valueFormat={(v) => formatCompact(v, locale)} /></CardBody>
        </Card>
        <Card>
          <CardHeader title={t('analytics.geo')} />
          <CardBody><BarList items={analytics.regions.slice(0, 8).map((r) => ({ label: r.name, value: r.users }))} valueFormat={(v) => formatCompact(v, locale)} /></CardBody>
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Smartphone className="size-4 text-fg-subtle" /> {t('analytics.platforms')}</span>} />
          <CardBody><DonutChart items={analytics.platforms} title={t('analytics.platforms')} valueFormat={(v) => `${v}%`} /></CardBody>
        </Card>
      </div>
    </>
  );
}
