'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clapperboard, Plus, Youtube } from 'lucide-react';
import {
  CONTENT_STATUSES,
  VIDEO_TYPES,
  isVideoFileBusy,
  videoFileNotices,
  type StudioVideo,
} from '@zornavo/shared';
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
import { ProcessingBadge, Thumb, VideoSheet } from '@/components/video-form';
import { formatMs } from '@/lib/media-extras';

export default function VideosPage() {
  const { t, locale } = useT();
  const { mode, can } = useSession();
  const api = getApi();
  const q = useQuery({
    queryKey: ['studio-videos', mode],
    queryFn: () => api.videos(mode),
    refetchInterval: (query) => (query.state.data?.some(isVideoFileBusy) ? 15_000 : false),
  });
  const canUpload = mode === 'artist' ? can('release.upload') : can('release.uploadOnBehalf');
  const [open, setOpen] = useState<StudioVideo | 'new' | null>(null);
  // Ro'yxat yangilansa — ochiq panel eng so'nggi holatni ko'rsatsin.
  const current = open && open !== 'new' ? (q.data?.find((v) => v.id === open.id) ?? open) : null;

  const columns: Column<StudioVideo>[] = [
    {
      id: 'title',
      header: t('videos.colVideo'),
      primary: true,
      sortValue: (v) => v.title,
      cell: (v) => (
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative">
            <Thumb url={v.thumbnailUrl} />
            {v.durationSec ? (
              <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[10px] font-medium text-white">
                {formatMs(v.durationSec * 1000)}
              </span>
            ) : null}
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium text-fg">{v.title}</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-fg-subtle">
              {v.source === 'youtube' && (
                <Youtube
                  className="size-3.5 shrink-0 text-red-400"
                  aria-label={t('videos.sourceYoutube')}
                />
              )}
              {t(`videos.types.${v.type}`)}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: 'track',
      header: t('videos.colTrack'),
      cell: (v) => (
        <span className="text-fg-muted">
          {[v.trackTitle, v.albumTitle && v.albumTitle !== v.trackTitle ? v.albumTitle : null]
            .filter(Boolean)
            .join(' · ') || '—'}
        </span>
      ),
      sortValue: (v) => v.trackTitle ?? '',
      hideOnMobile: true,
    },
    {
      id: 'status',
      header: t('videos.colStatus'),
      cell: (v) => (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={v.status} />
          {videoFileNotices(v).map((n) => (
            <span key={n} className="text-xs text-fg-subtle">
              {t(`videos.noticeShort.${n}`)}
            </span>
          ))}
        </div>
      ),
      sortValue: (v) => v.status,
    },
    {
      id: 'processing',
      header: t('videos.colProcessing'),
      cell: (v) => <ProcessingBadge state={v.processing} />,
      sortValue: (v) => v.processing,
      hideOnMobile: true,
    },
    {
      id: 'views',
      header: t('videos.colViews'),
      align: 'right',
      cell: (v) => (v.viewCount ? formatCompact(v.viewCount, locale) : '—'),
      sortValue: (v) => v.viewCount,
    },
    {
      id: 'created',
      header: t('videos.colCreated'),
      cell: (v) => formatDate(v.createdAt, locale),
      sortValue: (v) => v.createdAt,
      hideOnMobile: true,
    },
  ];

  const newButton = canUpload && (
    <Button onClick={() => setOpen('new')}>
      <Plus /> {t('videos.new')}
    </Button>
  );
  return (
    <>
      <PageHeader
        title={t('videos.title')}
        description={t('videos.subtitle')}
        actions={newButton}
      />
      <DataTable
        label={t('videos.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(v) => v.id}
        searchText={(v) => `${v.title} ${v.trackTitle ?? ''} ${v.albumTitle ?? ''}`}
        searchPlaceholder={t('videos.searchPlaceholder')}
        storageKey="studio-videos"
        initialSort={{ id: 'created', dir: 'desc' }}
        filters={[
          {
            id: 'status',
            label: t('videos.colStatus'),
            options: CONTENT_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
            predicate: (v, val) => v.status === val,
          },
          {
            id: 'type',
            label: t('videos.type'),
            options: VIDEO_TYPES.map((s) => ({ value: s, label: t(`videos.types.${s}`) })),
            predicate: (v, val) => v.type === val,
          },
        ]}
        onRowClick={setOpen}
        empty={
          <EmptyState
            icon={<Clapperboard />}
            title={t('videos.emptyTitle')}
            description={t('videos.emptyBody')}
            action={newButton}
          />
        }
      />
      {open && (
        <VideoSheet
          key={open === 'new' ? 'new' : open.id}
          open
          video={current}
          canUpload={canUpload}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
