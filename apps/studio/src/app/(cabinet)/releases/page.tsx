'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BarChart3, Disc3, ExternalLink, Pencil, Plus } from 'lucide-react';
import { CONTENT_STATUSES, RELEASE_TYPES, type ReleaseSummary } from '@zornavo/shared';
import {
  Avatar,
  Button,
  Callout,
  DataTable,
  DefinitionList,
  EmptyState,
  PageHeader,
  Sheet,
  StatusBadge,
  formatCompact,
  formatDate,
  formatDateTime,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { PublisherBadge } from '@/components/publisher';
import { inScope, labelOwnsRelease } from '@/lib/permissions';
import { isListSettling } from '@/lib/query-state';

function ReleasesInner() {
  const { t, locale } = useT();
  const { mode, can, ctx } = useSession();
  const api = getApi();
  const router = useRouter();
  const params = useSearchParams();
  const labelId = ctx.label?.id;
  // Leybl kabineti faqat o'z relizlarini ko'rsatadi (API ham cheklaydi — bu qo'shimcha himoya). Barqaror funksiya:
  // har renderda qayta filtrlanib yangi massiv bo'lmasin.
  const select = useCallback(
    (rows: ReleaseSummary[]) =>
      mode === 'label' && labelId ? rows.filter((r) => labelOwnsRelease(labelId, r)) : rows,
    [mode, labelId],
  );
  const q = useQuery({ queryKey: ['releases', mode], queryFn: () => api.releases(mode), select });
  // Keshdagi (eskirgan) ro'yxat ko'rsatilib, qayta yuklangach tartib o'zgarib qatorlar kursor ostida siljimasin:
  // sahifa ochilgandagi birinchi yangilash tugaguncha skeleton.
  const settling = isListSettling(q);
  const labels = mode === 'artist' ? (ctx.artist?.labels ?? []) : [];
  const canEdit = (r: ReleaseSummary) =>
    mode === 'artist'
      ? can('release.upload', r.labelId ?? undefined)
      : can('release.uploadOnBehalf');
  const [open, setOpen] = useState<ReleaseSummary | null>(null);
  const canUpload = mode === 'artist' ? can('release.upload') : can('release.uploadOnBehalf');

  useEffect(() => {
    const focus = params.get('focus');
    if (focus && q.data) setOpen(q.data.find((r) => r.id === focus) ?? null);
  }, [params, q.data]);

  const columns: Column<ReleaseSummary>[] = [
    {
      id: 'title',
      header: t('releases.colRelease'),
      primary: true,
      sortValue: (r) => r.title,
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={r.title} square size={40} />
          <div className="min-w-0">
            <p className="truncate font-medium text-fg">{r.title}</p>
            <p className="truncate text-xs text-fg-subtle">
              {mode === 'label' ? r.artistName : t(`releaseTypes.${r.type}`)}
            </p>
          </div>
        </div>
      ),
    },
    ...(mode === 'label'
      ? [
          {
            id: 'type',
            header: t('releases.colType'),
            cell: (r: ReleaseSummary) => t(`releaseTypes.${r.type}`),
            sortValue: (r: ReleaseSummary) => r.type,
          },
        ]
      : []),
    ...(labels.length
      ? [
          {
            id: 'publisher',
            header: t('publisher.column'),
            cell: (r: ReleaseSummary) => <PublisherBadge labelName={r.labelName} />,
            sortValue: (r: ReleaseSummary) => r.labelName ?? '',
          },
        ]
      : []),
    {
      id: 'status',
      header: t('releases.colStatus'),
      cell: (r) => <StatusBadge status={r.status} />,
      sortValue: (r) => r.status,
    },
    {
      id: 'date',
      header: t('releases.colDate'),
      cell: (r) => formatDate(r.releaseDate, locale),
      sortValue: (r) => r.releaseDate,
    },
    {
      id: 'tracks',
      header: t('releases.colTracks'),
      align: 'right',
      cell: (r) => r.trackCount,
      sortValue: (r) => r.trackCount,
      hideOnMobile: true,
    },
    {
      id: 'streams',
      header: t('releases.colStreams'),
      align: 'right',
      cell: (r) => (r.streams ? formatCompact(r.streams, locale) : '—'),
      sortValue: (r) => r.streams,
    },
    {
      id: 'updated',
      header: t('releases.colUpdated'),
      cell: (r) => formatDate(r.updatedAt, locale),
      sortValue: (r) => r.updatedAt,
      hideOnMobile: true,
    },
  ];

  return (
    <>
      <PageHeader
        title={t('releases.title')}
        description={t('releases.subtitle')}
        actions={
          canUpload && (
            <Button asChild>
              <Link href="/releases/new">
                <Plus /> {t('releases.new')}
              </Link>
            </Button>
          )
        }
      />
      {!canUpload && mode === 'artist' && (
        <Callout tone="info" className="mb-4" icon={<AlertTriangle />}>
          {t('releases.uploadBlocked')}
        </Callout>
      )}
      <DataTable
        label={t('releases.title')}
        rows={settling ? undefined : q.data}
        loading={settling}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(r) => r.id}
        searchText={(r) => `${r.title} ${r.artistName}`}
        searchPlaceholder={t('releases.searchPlaceholder')}
        storageKey="studio-releases"
        initialSort={{ id: 'updated', dir: 'desc' }}
        filters={[
          {
            id: 'status',
            label: t('releases.colStatus'),
            options: CONTENT_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
            predicate: (r, v) => r.status === v,
          },
          {
            id: 'type',
            label: t('releases.colType'),
            options: RELEASE_TYPES.map((s) => ({ value: s, label: t(`releaseTypes.${s}`) })),
            predicate: (r, v) => r.type === v,
          },
          ...(labels.length
            ? [
                {
                  id: 'publisher',
                  label: t('publisher.filter'),
                  options: [
                    { value: 'independent', label: t('publisher.independent') },
                    ...labels.map((m) => ({ value: m.labelId, label: m.labelName })),
                  ],
                  predicate: (r: ReleaseSummary, v: string) => inScope(r, v),
                },
              ]
            : []),
        ]}
        onRowClick={setOpen}
        empty={
          <EmptyState
            icon={<Disc3 />}
            title={t('releases.emptyTitle')}
            description={t('releases.emptyBody')}
            action={
              canUpload && (
                <Button asChild>
                  <Link href="/releases/new">
                    <Plus /> {t('releases.new')}
                  </Link>
                </Button>
              )
            }
          />
        }
      />
      <Sheet
        open={!!open}
        onOpenChange={(o) => {
          if (!o) {
            setOpen(null);
            if (params.get('focus')) router.replace('/releases');
          }
        }}
        title={open?.title ?? ''}
        description={open ? `${open.artistName} · ${t(`releaseTypes.${open.type}`)}` : undefined}
        closeLabel={t('common.close')}
        footer={
          open && (
            <>
              <Button variant="secondary" asChild>
                <Link href={`/releases/${open.id}`}>
                  <ExternalLink /> {t('releaseDetail.open')}
                </Link>
              </Button>
              {(open.status === 'draft' || open.status === 'rejected') && canEdit(open) && (
                <Button asChild>
                  <Link href={`/releases/new?from=${open.id}`}>
                    <Pencil />{' '}
                    {open.status === 'draft'
                      ? t('releases.continueDraft')
                      : t('releases.fixAndResubmit')}
                  </Link>
                </Button>
              )}
              {open.status === 'published' && (
                <Button variant="secondary" asChild>
                  <Link href={`/releases/${open.id}`}>
                    <BarChart3 /> {t('releases.viewStats')}
                  </Link>
                </Button>
              )}
            </>
          )
        }
      >
        {open && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              <Avatar name={open.title} square size={96} />
              <div className="flex flex-col items-start gap-2">
                <StatusBadge status={open.status} />
                <p className="text-sm text-fg-muted">{t(`releases.statusHelp.${open.status}`)}</p>
              </div>
            </div>
            {open.status === 'rejected' && open.rejectionReason && (
              <Callout tone="danger" title={t('releases.rejectedReason')}>
                {open.rejectionReason}
              </Callout>
            )}
            <DefinitionList
              items={[
                { label: t('releases.colType'), value: t(`releaseTypes.${open.type}`) },
                { label: t('releases.colTracks'), value: open.trackCount },
                { label: t('releases.colDate'), value: formatDate(open.releaseDate, locale) },
                {
                  label: t('releases.colStreams'),
                  value: open.streams ? formatCompact(open.streams, locale) : '—',
                },
                { label: t('releases.colUpdated'), value: formatDateTime(open.updatedAt, locale) },
                { label: t('releases.colArtist'), value: open.artistName },
                {
                  label: t('publisher.column'),
                  value: <PublisherBadge labelName={open.labelName} />,
                },
              ]}
            />
          </div>
        )}
      </Sheet>
    </>
  );
}

export default function ReleasesPage() {
  return (
    <Suspense>
      <ReleasesInner />
    </Suspense>
  );
}
