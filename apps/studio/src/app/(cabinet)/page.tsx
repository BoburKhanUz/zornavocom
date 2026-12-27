'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Download,
  FileSignature,
  Headphones,
  Heart,
  Plus,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type { StatsGranularity, StatsRange } from '@zornavo/shared';
import {
  Avatar,
  BarList,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ChartSkeleton,
  DonutChart,
  ErrorState,
  KpiCard,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  TimeSeriesChart,
  downloadCsv,
  formatCompact,
  formatNumber,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { aggregate } from '@/lib/series';
import { statsScopes } from '@/lib/permissions';
import { MyLabelsCard, PublisherFilter } from '@/components/publisher';

type Metric = 'streams' | 'listeners' | 'followers' | 'likes';

export default function DashboardPage() {
  const { t, locale } = useT();
  const { user, ctx, mode, can, permCtx } = useSession();
  const api = getApi();
  const [range, setRange] = useState<StatsRange>('28d');
  const [granularity, setGranularity] = useState<StatsGranularity>('day');
  const [metric, setMetric] = useState<Metric>('streams');
  const [artistId, setArtistId] = useState<string>('all');
  const [publisher, setPublisher] = useState<string>('all');
  const stats = useQuery({
    queryKey: ['stats', mode, range, artistId, publisher],
    queryFn: () =>
      api.stats(
        mode,
        range,
        mode === 'label' ? { artistId: artistId === 'all' ? undefined : artistId } : { publisher },
      ),
  });
  const roster = useQuery({
    queryKey: ['roster'],
    queryFn: () => api.roster(),
    enabled: mode === 'label',
  });
  const contracts = useQuery({ queryKey: ['contracts'], queryFn: () => api.contracts() });
  const releases = useQuery({ queryKey: ['releases', mode], queryFn: () => api.releases(mode) });
  const pendingContract = contracts.data?.find((c) => c.status === 'pending');
  const rejected = releases.data?.find((r) => r.status === 'rejected');
  const rangeLabel = {
    '7d': t('common.last7'),
    '28d': t('common.last28'),
    '90d': t('common.last90'),
    '365d': t('common.last365'),
  }[range];
  const data = stats.data;
  const series = data ? aggregate(data.series, granularity) : [];
  const metricLabel: Record<Metric, string> = {
    streams: t('dashboard.streams'),
    listeners: t('dashboard.listeners'),
    followers: t('dashboard.followers'),
    likes: t('dashboard.likes'),
  };
  const canUpload = mode === 'artist' ? can('release.upload') : can('release.uploadOnBehalf');

  return (
    <>
      <PageHeader
        title={t('dashboard.greeting', {
          name:
            mode === 'label'
              ? (user.displayName.split(' ')[0] ?? '')
              : (ctx.artist?.name ?? user.displayName),
        })}
        description={
          mode === 'artist'
            ? t('dashboard.subtitleArtist', { range: rangeLabel.toLowerCase() })
            : t('dashboard.subtitleLabel', {
                label: ctx.label?.name ?? '',
                range: rangeLabel.toLowerCase(),
              })
        }
        actions={
          <>
            {mode === 'label' && (
              <div className="w-48">
                <Select
                  aria-label={t('dashboard.artistFilter')}
                  value={artistId}
                  onValueChange={setArtistId}
                  options={[
                    { value: 'all', label: t('dashboard.allArtists') },
                    ...(roster.data ?? [])
                      .filter((a) => a.status === 'active')
                      .map((a) => ({ value: a.artistId, label: a.name })),
                  ]}
                />
              </div>
            )}
            {mode === 'artist' && (
              <PublisherFilter
                value={publisher}
                onChange={setPublisher}
                scopes={statsScopes(permCtx)}
              />
            )}
            <Segmented
              label={t('dashboard.range')}
              value={range}
              onChange={(r) => {
                setRange(r);
                if (r === '7d') setGranularity('day');
              }}
              options={[
                { value: '7d', label: t('common.last7') },
                { value: '28d', label: t('common.last28') },
                { value: '90d', label: t('common.last90') },
                { value: '365d', label: t('common.last365') },
              ]}
            />
            {canUpload && (
              <Button asChild>
                <Link href="/releases/new">
                  <Plus /> {t('dashboard.newRelease')}
                </Link>
              </Button>
            )}
          </>
        }
      />

      {(pendingContract || rejected) && (
        <div className="mb-6 grid gap-3 lg:grid-cols-2">
          {pendingContract && (
            <Callout tone="accent" icon={<FileSignature />} title={t('dashboard.pendingContract')}>
              <Link
                href="/contracts"
                className="font-semibold text-accent underline-offset-4 hover:underline"
              >
                {t('dashboard.pendingContractCta')} →
              </Link>
            </Callout>
          )}
          {rejected && (
            <Callout
              tone="danger"
              icon={<XCircle />}
              title={t('dashboard.rejectedRelease', { title: rejected.title })}
            >
              <Link
                href={`/releases?focus=${rejected.id}`}
                className="font-semibold text-red-300 underline-offset-4 hover:underline"
              >
                {t('dashboard.rejectedReleaseCta')} →
              </Link>
            </Callout>
          )}
        </div>
      )}

      {stats.isError ? (
        <Card>
          <ErrorState onRetry={() => stats.refetch()} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <KpiCard
              loading={!data}
              label={t('dashboard.streams')}
              icon={<Headphones />}
              value={data?.totals.streams.value ?? 0}
              previous={data?.totals.streams.previous}
              spark={data?.series.map((p) => p.streams)}
            />
            <KpiCard
              loading={!data}
              label={t('dashboard.listeners')}
              icon={<Users />}
              value={data?.totals.listeners.value ?? 0}
              previous={data?.totals.listeners.previous}
              spark={data?.series.map((p) => p.listeners)}
            />
            <KpiCard
              loading={!data}
              label={t('dashboard.followers')}
              icon={<UserPlus />}
              value={data?.totals.followers.value ?? 0}
              previous={data?.totals.followers.previous}
              spark={data?.series.map((p) => p.followers)}
            />
            <KpiCard
              loading={!data}
              label={t('dashboard.likes')}
              icon={<Heart />}
              value={data?.totals.likes.value ?? 0}
              previous={data?.totals.likes.previous}
              spark={data?.series.map((p) => p.likes)}
            />
          </div>

          <Card className="mt-4">
            <CardHeader
              title={t('dashboard.chartTitle')}
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Segmented
                    size="sm"
                    label={t('dashboard.streams')}
                    value={metric}
                    onChange={setMetric}
                    options={(Object.keys(metricLabel) as Metric[]).map((m) => ({
                      value: m,
                      label: metricLabel[m],
                    }))}
                  />
                  <Segmented
                    size="sm"
                    label={t('dashboard.granularity')}
                    value={granularity}
                    onChange={setGranularity}
                    options={[
                      { value: 'day', label: t('common.day') },
                      { value: 'week', label: t('common.week') },
                      ...(range === '90d' || range === '365d'
                        ? [{ value: 'month' as const, label: t('common.month') }]
                        : []),
                    ]}
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('dashboard.exportCsv')}
                    disabled={!data}
                    onClick={() =>
                      downloadCsv(`zornavo-stats-${range}.csv`, [
                        ['date', 'streams', 'listeners', 'followers', 'likes'],
                        ...series.map((p) => [
                          p.date,
                          p.streams,
                          p.listeners,
                          p.followers,
                          p.likes,
                        ]),
                      ])
                    }
                  >
                    <Download />
                  </Button>
                </div>
              }
            />
            <CardBody>
              {data ? (
                <TimeSeriesChart
                  title={metricLabel[metric]}
                  data={series}
                  xKey="date"
                  series={[{ key: metric, label: metricLabel[metric] }]}
                  dateFormat={
                    granularity === 'month' ? { month: 'short', year: '2-digit' } : undefined
                  }
                />
              ) : (
                <ChartSkeleton />
              )}
            </CardBody>
          </Card>

          {mode === 'artist' && !!ctx.artist?.labels.length && (
            <div className="mt-4">
              <MyLabelsCard />
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title={t('dashboard.topTracks')} />
              <CardBody className="pt-3">
                {!data ? (
                  <div className="flex flex-col gap-3">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Skeleton key={i} className="h-10" />
                    ))}
                  </div>
                ) : (
                  <div className="-mx-4 overflow-x-auto sm:-mx-5">
                    <table className="w-full min-w-[480px] text-sm">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wide text-fg-subtle">
                          <th className="w-10 px-4 py-2 font-semibold sm:px-5">#</th>
                          <th className="px-2 py-2 font-semibold">{t('dashboard.track')}</th>
                          <th className="px-2 py-2 text-right font-semibold">
                            {t('dashboard.streams')}
                          </th>
                          <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">
                            {t('dashboard.listeners')}
                          </th>
                          <th className="px-4 py-2 text-right font-semibold sm:px-5">
                            {t('dashboard.saves')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.topTracks.map((tr, i) => (
                          <tr key={tr.id} className="border-t border-line">
                            <td className="tabular px-4 py-2.5 text-fg-subtle sm:px-5">{i + 1}</td>
                            <td className="px-2 py-2.5">
                              <div className="flex items-center gap-3">
                                <Avatar name={tr.title} square size={36} />
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-fg">{tr.title}</p>
                                  <p className="truncate text-xs text-fg-subtle">{tr.artistName}</p>
                                </div>
                              </div>
                            </td>
                            <td className="tabular px-2 py-2.5 text-right text-fg">
                              {formatNumber(tr.streams, locale)}
                            </td>
                            <td className="tabular hidden px-2 py-2.5 text-right text-fg-muted sm:table-cell">
                              {formatNumber(tr.listeners, locale)}
                            </td>
                            <td className="tabular px-4 py-2.5 text-right text-fg-muted sm:px-5">
                              {formatCompact(tr.saves, locale)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t('dashboard.sources')} />
              <CardBody>
                {!data ? (
                  <Skeleton className="h-64" />
                ) : (
                  <BarList
                    items={data.sources.map((s) => ({
                      label: t(`sources.${s.source}`),
                      value: s.streams,
                      hint: `${Math.round((s.streams / data.totals.streams.value) * 100)}%`,
                    }))}
                    valueFormat={(v) => formatCompact(v, locale)}
                  />
                )}
              </CardBody>
            </Card>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title={t('dashboard.geography')} />
              <CardBody className="pt-3">
                {!data ? (
                  <Skeleton className="h-64" />
                ) : (
                  <div
                    className="-mx-4 max-h-[360px] overflow-auto rounded-md focus-visible:outline-2 focus-visible:outline-accent sm:-mx-5"
                    tabIndex={0}
                    role="region"
                    aria-label={t('dashboard.geography')}
                  >
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-bg-raised">
                        <tr className="text-left text-xs uppercase tracking-wide text-fg-subtle">
                          <th className="px-4 py-2 font-semibold sm:px-5">{t('dashboard.city')}</th>
                          <th className="px-2 py-2 font-semibold">{t('dashboard.country')}</th>
                          <th className="px-2 py-2 text-right font-semibold">
                            {t('dashboard.listeners')}
                          </th>
                          <th className="px-4 py-2 text-right font-semibold sm:px-5">
                            {t('dashboard.streams')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.geography.map((g) => (
                          <tr key={g.city} className="border-t border-line">
                            <td className="px-4 py-2.5 font-medium text-fg sm:px-5">{g.city}</td>
                            <td className="px-2 py-2.5 text-fg-muted">
                              {t(`countries.${g.country as 'UZ'}`)}
                            </td>
                            <td className="tabular px-2 py-2.5 text-right text-fg">
                              {formatNumber(g.listeners, locale)}
                            </td>
                            <td className="tabular px-4 py-2.5 text-right text-fg-muted sm:px-5">
                              {formatNumber(g.streams, locale)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t('dashboard.devices')} />
              <CardBody>
                {!data ? (
                  <Skeleton className="h-32" />
                ) : (
                  <DonutChart
                    title={t('dashboard.devices')}
                    items={data.devices.map((d) => ({
                      label: t(`devices.${d.device}`),
                      value: d.share,
                    }))}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
