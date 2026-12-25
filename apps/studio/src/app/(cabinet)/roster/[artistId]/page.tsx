'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Disc3,
  Heart,
  Lock,
  Music2,
  Upload,
  UserRound,
  Users,
} from 'lucide-react';
import type { LabelArtist, LabelArtistPermissions } from '@zornavo/shared';
import {
  Avatar,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  KpiCard,
  PageHeader,
  Skeleton,
  StatusBadge,
  Switch,
  formatCompact,
  formatDate,
  formatNumber,
  formatPercent,
  formatUzs,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { ROSTER_PERM_KEYS, artistLabelReleases, revenueShareSummary } from '@/lib/roster';

/** Leybl kabineti: san'atkor sahifasi — profil, statistika, leybl relizlari, ruxsatlar va daromad ulushi. */
export default function RosterArtistPage() {
  const { t, locale } = useT();
  const { artistId } = useParams<{ artistId: string }>();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const manage = can('roster.manage');
  const canRevenue = can('revenue.view');
  const roster = useQuery({ queryKey: ['roster'], queryFn: () => api.roster() });
  const a = roster.data?.find((x) => x.artistId === artistId);
  const active = a?.status === 'active';
  const stats = useQuery({
    queryKey: ['stats', 'label', '28d', artistId],
    queryFn: () => api.stats('label', '28d', { artistId }),
    enabled: active,
  });
  const releases = useQuery({
    queryKey: ['releases', 'label'],
    queryFn: () => api.releases('label'),
    enabled: !!a,
  });
  const revenue = useQuery({
    queryKey: ['label-artist-revenue', 'all', artistId],
    queryFn: () => api.labelArtistRevenue({ artistId }),
    enabled: active && canRevenue,
  });

  const permMut = useMutation({
    mutationFn: (p: LabelArtistPermissions) => api.updateArtistPermissions(artistId, p),
    onMutate: async (p) => {
      const prev = qc.getQueryData<LabelArtist[]>(['roster']);
      qc.setQueryData<LabelArtist[]>(['roster'], (l) =>
        l?.map((x) => (x.artistId === artistId ? { ...x, permissions: p } : x)),
      );
      return { prev };
    },
    onSuccess: () => toast.success(t('roster.permsUpdated')),
    onError: (e, _p, c) => {
      qc.setQueryData(['roster'], c?.prev);
      toast.error(errorMessage(t, e));
    },
  });

  if (roster.isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (!a) {
    return (
      <Card>
        <EmptyState
          icon={<UserRound />}
          title={t('rosterDetail.notFound')}
          description={
            roster.error ? errorMessage(t, roster.error) : t('rosterDetail.notFoundBody')
          }
          action={
            <Button variant="secondary" asChild>
              <Link href="/roster">{t('rosterDetail.back')}</Link>
            </Button>
          }
        />
      </Card>
    );
  }

  const own = artistLabelReleases(releases.data, artistId);
  const share = revenueShareSummary(revenue.data);
  const totals = stats.data?.totals;

  return (
    <>
      <Link
        href="/roster"
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft className="size-4" /> {t('rosterDetail.back')}
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={a.name} src={a.avatarUrl} size={48} />
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate">{a.name}</span>
              {a.verified && (
                <BadgeCheck
                  className="size-5 shrink-0 text-accent"
                  aria-label={t('profile.verified')}
                />
              )}
            </span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={a.status} />
            <span>
              {a.joinedAt
                ? t('rosterDetail.joined', { date: formatDate(a.joinedAt, locale) })
                : t('rosterDetail.notJoined')}
            </span>
          </span>
        }
        actions={
          active && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" asChild>
                <Link href={`/?artist=${a.artistId}`}>
                  <BarChart3 /> {t('rosterDetail.openStats')}
                </Link>
              </Button>
              {can('release.uploadOnBehalf') && (
                <Button asChild>
                  <Link href={`/releases/new?artist=${a.artistId}`}>
                    <Upload /> {t('roster.uploadFor')}
                  </Link>
                </Button>
              )}
            </div>
          )
        }
      />

      {active && (
        <section aria-label={t('rosterDetail.statsTitle')} className="mb-6">
          <h2 className="mb-3 text-base font-semibold text-fg">{t('rosterDetail.statsTitle')}</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              label={t('rosterDetail.streams')}
              value={totals?.streams.value ?? 0}
              previous={totals?.streams.previous}
              icon={<Music2 />}
              loading={stats.isLoading}
              format={(v) => formatCompact(v, locale)}
            />
            <KpiCard
              label={t('rosterDetail.uniqueListeners')}
              value={totals?.listeners.value ?? 0}
              previous={totals?.listeners.previous}
              icon={<Users />}
              loading={stats.isLoading}
              format={(v) => formatCompact(v, locale)}
            />
            <KpiCard
              label={t('rosterDetail.followers')}
              value={totals?.followers.value ?? 0}
              previous={totals?.followers.previous}
              icon={<UserRound />}
              loading={stats.isLoading}
              format={(v) => formatCompact(v, locale)}
            />
            <KpiCard
              label={t('rosterDetail.likes')}
              value={totals?.likes.value ?? 0}
              previous={totals?.likes.previous}
              icon={<Heart />}
              loading={stats.isLoading}
              format={(v) => formatCompact(v, locale)}
            />
          </div>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0">
          <CardHeader
            title={t('rosterDetail.releasesTitle')}
            description={`${t('rosterDetail.listeners')}: ${a.monthlyListeners ? formatCompact(a.monthlyListeners, locale) : '—'} · ${t('rosterDetail.releases')}: ${a.releases}`}
          />
          <CardBody className="pt-0">
            {releases.isLoading ? (
              <Skeleton className="h-40 rounded-lg" />
            ) : own.length === 0 ? (
              <EmptyState icon={<Disc3 />} title={t('rosterDetail.releasesEmpty')} />
            ) : (
              <ul className="divide-y divide-line" data-testid="roster-artist-releases">
                {own.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/releases/${r.id}`}
                      className="flex items-center gap-3 rounded-md py-2.5 hover:bg-white/[0.03]"
                    >
                      <Avatar name={r.title} src={r.coverUrl} size={40} square />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg">
                          {r.title}
                        </span>
                        <span className="block text-xs text-fg-subtle">
                          {t(`releaseTypes.${r.type}`)} ·{' '}
                          {r.releaseDate ? formatDate(r.releaseDate, locale) : '—'}
                        </span>
                      </span>
                      <span className="hidden text-right text-xs tabular-nums text-fg-muted sm:block">
                        {formatCompact(r.streams, locale)}
                      </span>
                      <StatusBadge status={r.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader
              title={t('rosterDetail.permissionsTitle')}
              description={manage ? undefined : t('roster.noManage')}
            />
            <CardBody className="pt-0">
              <ul className="flex flex-col gap-1">
                {ROSTER_PERM_KEYS.map((k) => (
                  <li key={k}>
                    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-md px-1">
                      <span>
                        <span className="block text-sm font-medium text-fg">{t(`perms.${k}`)}</span>
                        <span className="block text-xs text-fg-subtle">{t(`perms.${k}Hint`)}</span>
                      </span>
                      <Switch
                        checked={a.permissions[k]}
                        disabled={!manage || !active || permMut.isPending}
                        onCheckedChange={(v) => permMut.mutate({ ...a.permissions, [k]: v })}
                        aria-label={`${a.name}: ${t(`perms.${k}`)}`}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t('rosterDetail.revenueTitle')}
              description={t('rosterDetail.revenueHint')}
            />
            <CardBody className="pt-0">
              {!canRevenue ? (
                <p className="flex items-center gap-2 text-sm text-fg-muted">
                  <Lock className="size-4" /> {t('rosterDetail.revenueLocked')}
                </p>
              ) : revenue.isLoading ? (
                <Skeleton className="h-28 rounded-lg" />
              ) : !share ? (
                <p className="text-sm text-fg-muted">{t('rosterDetail.revenueEmpty')}</p>
              ) : (
                <div className="flex flex-col gap-3" data-testid="roster-artist-revenue">
                  <p className="text-2xl font-semibold tabular-nums text-fg">
                    {formatUzs(share.grossUzs, locale)}
                  </p>
                  <div className="flex h-2 overflow-hidden rounded-full bg-white/10" aria-hidden>
                    <span className="bg-accent" style={{ width: `${share.labelRatio * 100}%` }} />
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-fg-subtle">{t('revenueByArtist.labelShare')}</dt>
                      <dd className="font-medium tabular-nums text-fg">
                        {formatUzs(share.labelShareUzs, locale)}
                      </dd>
                      <dd className="text-xs text-fg-subtle">
                        {t('rosterDetail.shareOf', {
                          percent: formatPercent(share.labelRatio, locale),
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-fg-subtle">{t('revenueByArtist.artistShare')}</dt>
                      <dd className="font-medium tabular-nums text-fg">
                        {formatUzs(share.artistShareUzs, locale)}
                      </dd>
                      <dd className="text-xs text-fg-subtle">
                        {t('rosterDetail.shareOf', {
                          percent: formatPercent(1 - share.labelRatio, locale),
                        })}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs text-fg-subtle">
                    {t('revenueByArtist.streams')}: {formatNumber(share.countedStreams, locale)}
                  </p>
                  <Button variant="secondary" size="sm" asChild>
                    <Link href="/revenue#by-artist">{t('rosterDetail.openRevenue')}</Link>
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
