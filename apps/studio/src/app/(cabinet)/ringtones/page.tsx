'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, Plus } from 'lucide-react';
import { CONTENT_STATUSES, type StudioRingtone } from '@zornavo/shared';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  StatusBadge,
  formatCompact,
  formatDate,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { RingtoneSheet } from '@/components/ringtone-form';
import { ProcessingBadge } from '@/components/video-form';
import { formatMs } from '@/lib/media-extras';

export default function RingtonesPage() {
  const { t, locale } = useT();
  const { mode, can } = useSession();
  const api = getApi();
  // Fayllar tayyorlanayotgan bo'lsa — ro'yxat qisqa oraliqda yangilanadi.
  const q = useQuery({
    queryKey: ['studio-ringtones', mode],
    queryFn: () => api.ringtones(mode),
    refetchInterval: (query) =>
      query.state.data?.some((r) => r.processing === 'processing' || r.processing === 'pending')
        ? 4_000
        : false,
  });
  const canUpload = mode === 'artist' ? can('release.upload') : can('release.uploadOnBehalf');
  const [open, setOpen] = useState<StudioRingtone | 'new' | null>(null);
  const current = open && open !== 'new' ? (q.data?.find((r) => r.id === open.id) ?? open) : null;

  const columns: Column<StudioRingtone>[] = [
    {
      id: 'title',
      header: t('ringtones.colRingtone'),
      primary: true,
      sortValue: (r) => r.title,
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">
            <BellRing className="size-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium text-fg">{r.title}</p>
            <p className="truncate text-xs text-fg-subtle">
              {r.trackTitle
                ? t('ringtones.fromTrack', { title: r.trackTitle })
                : t('ringtones.uploadedFile')}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: 'duration',
      header: t('ringtones.colDuration'),
      cell: (r) => (
        <span className="tabular-nums">
          {r.startMs != null && r.source === 'track'
            ? `${formatMs(r.startMs)}–${formatMs(r.startMs + r.durationMs)}`
            : formatMs(r.durationMs)}
        </span>
      ),
      sortValue: (r) => r.durationMs,
      hideOnMobile: true,
    },
    {
      id: 'status',
      header: t('ringtones.colStatus'),
      cell: (r) => <StatusBadge status={r.status} />,
      sortValue: (r) => r.status,
    },
    {
      id: 'formats',
      header: t('ringtones.colFormats'),
      cell: (r) =>
        r.formats.length ? (
          <span className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
            {r.formats.join(' · ')}
          </span>
        ) : (
          <ProcessingBadge state={r.processing} />
        ),
      sortValue: (r) => r.formats.length,
      hideOnMobile: true,
    },
    {
      id: 'downloads',
      header: t('ringtones.colDownloads'),
      align: 'right',
      cell: (r) => (r.downloadCount ? formatCompact(r.downloadCount, locale) : '—'),
      sortValue: (r) => r.downloadCount,
    },
    {
      id: 'created',
      header: t('videos.colCreated'),
      cell: (r) => formatDate(r.createdAt, locale),
      sortValue: (r) => r.createdAt,
      hideOnMobile: true,
    },
  ];

  const newButton = canUpload && (
    <Button onClick={() => setOpen('new')}>
      <Plus /> {t('ringtones.new')}
    </Button>
  );
  return (
    <>
      <PageHeader
        title={t('ringtones.title')}
        description={t('ringtones.subtitle')}
        actions={newButton}
      />
      <DataTable
        label={t('ringtones.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(r) => r.id}
        searchText={(r) => `${r.title} ${r.trackTitle ?? ''}`}
        searchPlaceholder={t('ringtones.searchPlaceholder')}
        storageKey="studio-ringtones"
        initialSort={{ id: 'created', dir: 'desc' }}
        filters={[
          {
            id: 'status',
            label: t('ringtones.colStatus'),
            options: CONTENT_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
            predicate: (r, v) => r.status === v,
          },
        ]}
        onRowClick={setOpen}
        empty={
          <EmptyState
            icon={<BellRing />}
            title={t('ringtones.emptyTitle')}
            description={t('ringtones.emptyBody')}
            action={newButton}
          />
        }
      />
      {open && (
        <RingtoneSheet
          key={open === 'new' ? 'new' : open.id}
          open
          ringtone={current}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
