'use client';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileClock,
  Gavel,
  LifeBuoy,
  Lock,
  Mic2,
  Radio,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  BarList,
  Button,
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  PageHeader,
  Skeleton,
  StatusBadge,
  TimeSeriesChart,
  formatCompact,
  formatNumber,
} from '@zornavo/panel-ui';
import { useQuery } from '@tanstack/react-query';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { opsApi } from '@/lib/api-ext/ops';
import { useDashboardSummary } from '@/lib/pending-counts';

export default function DashboardPage() {
  const { t, locale } = useT();
  const { me, can } = useSession();
  const summary = useDashboardSummary();
  const geo = useQuery({
    queryKey: ['analytics', '30'],
    queryFn: () => opsApi().analytics(30),
    enabled: can('analytics.view'),
    staleTime: 60_000,
  });
  const pending = summary.data?.pending;
  const takedowns = useResource('takedowns');
  const apps = useResource('applications');
  const services = useResource('services');
  // "Sozlanmagan" (masalan, Meilisearch yo'q) muammo emas — faqat degraded/down ko'rsatiladi.
  const issues =
    services.data?.filter(
      (s) => s.status !== 'healthy' && (s.status as string) !== 'not_configured',
    ) ?? [];
  const series = summary.data?.playsSeries ?? [];
  const streams = series.map((p) => ({ date: p.date, streams: p.plays }));
  const dau = series.map((p) => p.activeUsers);
  const kpis = summary.data?.kpis;
  const tasks = [
    {
      show: can('moderation.review'),
      n: pending?.moderation,
      label: t('nav.moderation'),
      href: '/moderation',
      icon: ShieldCheck,
    },
    {
      show: true,
      n: pending?.approvals,
      label: t('dashboard.pendingApprovals'),
      href: '/security/approvals',
      icon: Lock,
    },
    {
      show: can('support.manage'),
      n: pending?.tickets,
      label: t('dashboard.openTickets'),
      href: '/support',
      icon: LifeBuoy,
    },
    {
      show: can('fraud.review'),
      n: pending?.fraud,
      label: t('dashboard.fraudFlags'),
      href: '/fraud',
      icon: ShieldAlert,
    },
    {
      show: can('copyright.manage'),
      n: takedowns.data?.filter((x) => x.status === 'received' || x.status === 'disputed').length,
      label: t('dashboard.takedowns'),
      href: '/copyright',
      icon: Gavel,
    },
    {
      show: can('partners.manage'),
      n: apps.data?.filter((x) => x.status === 'pending').length,
      label: t('dashboard.applications'),
      href: '/artists',
      icon: Mic2,
    },
  ].filter((x) => x.show);

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.subtitle')}
        actions={
          can('moderation.review') && (
            <Button asChild>
              <Link href="/moderation">
                <ShieldCheck /> {t('dashboard.queueCta')}
              </Link>
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KpiCard
          label={t('dashboard.dau')}
          value={kpis?.dau ?? 0}
          loading={!kpis}
          spark={dau}
          icon={<Users />}
          format={(v) => formatCompact(v, locale)}
        />
        <KpiCard
          label={t('analytics.mau')}
          value={kpis?.mau ?? 0}
          loading={!kpis}
          icon={<Radio />}
          format={(v) => formatCompact(v, locale)}
        />
        <KpiCard
          label={t('dashboard.newUsers')}
          value={kpis?.newUsersToday ?? 0}
          loading={!kpis}
          icon={<UserPlus />}
          format={(v) => formatNumber(v, locale)}
        />
        <KpiCard
          label={t('dashboard.streams')}
          value={kpis?.playsToday ?? 0}
          loading={!kpis}
          spark={streams.map((s) => s.streams)}
          icon={<Activity />}
          format={(v) => formatCompact(v, locale)}
        />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title={t('dashboard.streamsChart')} />
          <CardBody>
            {summary.data ? (
              <TimeSeriesChart
                data={streams}
                xKey="date"
                series={[{ key: 'streams', label: t('cols.streams') }]}
                valueFormat={(v) => formatCompact(v, locale)}
                title={t('dashboard.streamsChart')}
                height={340}
              />
            ) : (
              <Skeleton className="h-[340px]" />
            )}
          </CardBody>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t('dashboard.tasks')} />
            <ul className="divide-y divide-line">
              {tasks.map((x) => (
                <li key={x.href}>
                  <Link
                    href={x.href}
                    className="flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-white/[0.03] focus-visible:bg-white/[0.03]"
                  >
                    <x.icon className="size-5 shrink-0 text-fg-subtle" />
                    <span className="flex-1 text-sm text-fg-muted">
                      {x.n === undefined ? (
                        <Skeleton className="inline-block h-4 w-6 align-middle" />
                      ) : (
                        <span className="mr-1 text-base font-semibold tabular text-fg">{x.n}</span>
                      )}{' '}
                      {x.label}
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
                {issues.length ? (
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-300" />
                ) : (
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">
                    {issues.length
                      ? t('dashboard.systemIssues', { count: issues.length })
                      : t('dashboard.systemOk')}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {issues.map((s) => (
                      <li key={s.name}>
                        <StatusBadge
                          status={s.status}
                          label={`${s.name}: ${t(`status.${s.status}`)}`}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/ops/health">{t('common.details')}</Link>
                </Button>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
      {can('analytics.view') && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title={t('analytics.topSearches')} />
            <CardBody>
              {geo.data ? (
                !geo.data.topSearches.length ? (
                  <p className="text-sm text-fg-subtle">{t('common.noResults')}</p>
                ) : (
                  <BarList
                    items={geo.data.topSearches
                      .slice(0, 5)
                      .map((r) => ({ label: r.query, value: r.count }))}
                    valueFormat={(v) => formatCompact(v, locale)}
                  />
                )
              ) : (
                <Skeleton className="h-40" />
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('analytics.geo')} />
            <CardBody>
              {geo.data ? (
                !geo.data.regions.length ? (
                  <p className="text-sm text-fg-subtle">{t('common.noResults')}</p>
                ) : (
                  <BarList
                    items={geo.data.regions
                      .slice(0, 5)
                      .map((r) => ({ label: r.name, value: r.users }))}
                    valueFormat={(v) => formatCompact(v, locale)}
                  />
                )
              ) : (
                <Skeleton className="h-40" />
              )}
            </CardBody>
          </Card>
        </div>
      )}
      <p className="mt-6 flex items-center gap-1.5 text-xs text-fg-subtle">
        <FileClock className="size-3.5" /> {me.email}
      </p>
    </>
  );
}
