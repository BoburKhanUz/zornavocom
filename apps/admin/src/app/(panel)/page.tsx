'use client';
import Link from 'next/link';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, FileClock, Gavel, LifeBuoy, Lock, Mic2, Radio, ShieldAlert, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { BarList, Button, Card, CardBody, CardHeader, KpiCard, PageHeader, Skeleton, StatusBadge, TimeSeriesChart, formatCompact, formatNumber } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { analytics, seriesDays } from '@/lib/mock-data';

const streams30 = seriesDays(30, 412_000, 0.1, 3).map((p) => ({ date: p.date, streams: p.value }));

export default function DashboardPage() {
  const { t, locale } = useT();
  const { me, can } = useSession();
  const mod = useResource('moderation');
  const approvals = useResource('approvals');
  const tickets = useResource('tickets');
  const fraud = useResource('fraud');
  const takedowns = useResource('takedowns');
  const apps = useResource('applications');
  const services = useResource('services');
  const issues = services.data?.filter((s) => s.status !== 'healthy') ?? [];
  const dau = analytics.dau.map((d) => d.dau);
  const tasks = [
    { show: can('moderation.review'), n: mod.data?.length, label: t('nav.moderation'), href: '/moderation', icon: ShieldCheck },
    { show: can('security.manage'), n: approvals.data?.filter((a) => a.status === 'pending').length, label: t('dashboard.pendingApprovals'), href: '/security/approvals', icon: Lock },
    { show: can('support.manage'), n: tickets.data?.filter((x) => x.status === 'open').length, label: t('dashboard.openTickets'), href: '/support', icon: LifeBuoy },
    { show: can('fraud.review'), n: fraud.data?.filter((x) => x.status === 'open').length, label: t('dashboard.fraudFlags'), href: '/fraud', icon: ShieldAlert },
    { show: can('copyright.manage'), n: takedowns.data?.filter((x) => x.status === 'received' || x.status === 'disputed').length, label: t('dashboard.takedowns'), href: '/copyright', icon: Gavel },
    { show: can('partners.manage'), n: apps.data?.filter((x) => x.status === 'pending').length, label: t('dashboard.applications'), href: '/artists', icon: Mic2 },
  ].filter((x) => x.show);

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.subtitle')}
        actions={can('moderation.review') && <Button asChild><Link href="/moderation"><ShieldCheck /> {t('dashboard.queueCta')}</Link></Button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KpiCard label={t('dashboard.realtime')} value={analytics.realtime} icon={<Radio />} format={(v) => formatNumber(v, locale)} />
        <KpiCard label={t('dashboard.dau')} value={dau.at(-1)!} previous={dau.at(-8)} spark={dau.slice(-14)} icon={<Users />} format={(v) => formatCompact(v, locale)} />
        <KpiCard label={t('dashboard.newUsers')} value={1842} previous={1610} icon={<UserPlus />} format={(v) => formatNumber(v, locale)} />
        <KpiCard label={t('dashboard.streams')} value={streams30.at(-1)!.streams} previous={streams30.at(-2)!.streams} spark={streams30.slice(-14).map((s) => s.streams)} icon={<Activity />} format={(v) => formatCompact(v, locale)} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title={t('dashboard.streamsChart')} />
          <CardBody>
            <TimeSeriesChart data={streams30} xKey="date" series={[{ key: 'streams', label: t('cols.streams') }]} valueFormat={(v) => formatCompact(v, locale)} title={t('dashboard.streamsChart')} height={340} />
          </CardBody>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t('dashboard.tasks')} />
            <ul className="divide-y divide-line">
              {tasks.map((x) => (
                <li key={x.href}>
                  <Link href={x.href} className="flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-white/[0.03] focus-visible:bg-white/[0.03]">
                    <x.icon className="size-5 shrink-0 text-fg-subtle" />
                    <span className="flex-1 text-sm text-fg-muted">
                      {x.n === undefined ? <Skeleton className="inline-block h-4 w-6 align-middle" /> : <span className="mr-1 text-base font-semibold tabular text-fg">{x.n}</span>} {x.label}
                    </span>
                    <ArrowRight className="size-4 text-fg-subtle" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          {can('ops.view') && (
            <Card>
              <CardBody className="flex items-start gap-3">
                {issues.length ? <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-300" /> : <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" />}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">{issues.length ? t('dashboard.systemIssues', { count: issues.length }) : t('dashboard.systemOk')}</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {issues.map((s) => <li key={s.name}><StatusBadge status={s.status} label={`${s.name}: ${t(`status.${s.status}`)}`} /></li>)}
                  </ul>
                </div>
                <Button variant="ghost" size="sm" asChild><Link href="/ops/health">{t('common.details')}</Link></Button>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('dashboard.topTracks')} />
          <CardBody>
            <BarList items={[['Sog‘inch — Shahzoda', 84210], ['Bahor kuyi — Nurafshon', 71400], ['Samarqand tunlari — Malika Oydin', 60120], ['Navro‘z — Ozodbek Nazarbekov', 48800], ['Yuragim — Rayhon', 41020]].map(([l, v]) => ({ label: l as string, value: v as number }))} valueFormat={(v) => formatCompact(v, locale)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t('analytics.geo')} />
          <CardBody>
            <BarList items={analytics.regions.slice(0, 5).map((r) => ({ label: r.name, value: r.users }))} valueFormat={(v) => formatCompact(v, locale)} />
          </CardBody>
        </Card>
      </div>
      <p className="mt-6 flex items-center gap-1.5 text-xs text-fg-subtle"><FileClock className="size-3.5" /> {me.email}</p>
    </>
  );
}
