'use client';
import { CreditCard, RotateCcw, TrendingDown, Users, Wallet } from 'lucide-react';
import { Card, CardBody, CardHeader, DonutChart, KpiCard, PageHeader, SimpleBarChart, StatusBadge, formatCompact, formatDateTime, formatPercent, formatUzs } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';

const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

export default function FinancePage() {
  const { t, locale } = useT();
  const tx = useResource('transactions');
  const ok = (tx.data ?? []).filter((x) => x.status === 'succeeded');
  const refunds = (tx.data ?? []).filter((x) => x.status === 'refunded');
  const byProvider = ['click', 'payme', 'uzum', 'card'].map((p) => ({ label: p === 'card' ? 'Uzcard/Humo' : p[0]!.toUpperCase() + p.slice(1), value: ok.filter((x) => x.provider === p).reduce((s, x) => s + x.amountUzs, 0) }));
  // Bepul rejim: real tushum yo'q; grafik sinov to'lovlari asosida
  const revenue = MONTHS.map((m, i) => ({ month: m.slice(5), revenue: Math.round(800_000 * Math.pow(1.32, i)) }));
  return (
    <>
      <PageHeader title={t('finance.title')} description={t('finance.subtitle')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KpiCard label={t('finance.mrr')} value={revenue.at(-1)!.revenue} previous={revenue.at(-2)!.revenue} icon={<Wallet />} format={(v) => formatUzs(v, locale)} />
        <KpiCard label={t('finance.subs')} value={1284} previous={1104} icon={<Users />} format={(v) => formatCompact(v, locale)} />
        <KpiCard label={t('finance.arpu')} value={31200} previous={30400} icon={<CreditCard />} format={(v) => formatUzs(v, locale)} />
        <KpiCard label={t('finance.churn')} value={0.041} previous={0.048} icon={<TrendingDown />} format={(v) => formatPercent(v, locale)} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title={t('finance.revenueChart')} />
          <CardBody><SimpleBarChart data={revenue} xKey="month" yKey="revenue" label={t('finance.revenueChart')} valueFormat={(v) => formatCompact(v, locale)} highlightIndex={revenue.length - 1} /></CardBody>
        </Card>
        <Card>
          <CardHeader title={t('finance.byProvider')} />
          <CardBody><DonutChart items={byProvider} title={t('finance.byProvider')} valueFormat={(v) => formatUzs(v, locale)} /></CardBody>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader title={<span className="flex items-center gap-2"><RotateCcw className="size-4 text-fg-subtle" /> {t('finance.refunds')}</span>} />
        <ul className="divide-y divide-line">
          {refunds.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <span className="font-mono text-xs text-fg-subtle">{x.id}</span>
              <span className="flex-1 text-fg">{x.userName}</span>
              <span className="tabular text-fg">{formatUzs(x.amountUzs, locale)}</span>
              <span className="text-fg-subtle">{formatDateTime(x.createdAt, locale)}</span>
              <StatusBadge status={x.status} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
