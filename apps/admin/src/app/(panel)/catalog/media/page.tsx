'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, EyeOff, Film, Pencil, Play, Plus, Send, Upload, Youtube } from 'lucide-react';
import { VIDEO_TYPES, isVideoFileBusy, videoFileNotices } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  DataTable,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  Progress,
  Segmented,
  Select,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  VideoPreview,
  formatCompact,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import {
  gapsApi,
  videoStatusAction,
  type AdminRingtone,
  type AdminVideo,
  type PickOption,
} from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { errorCode } from '@/lib/errors';
import { useSession } from '@/components/session';
import { EntityPicker } from '@/components/entity-picker';
import { FilePreview } from '@/components/release-form';
import { clock, parseClock } from '@/lib/media-time';

const YT = /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i;
/** Katalog → Video va ringtonlar (admin API: /admin/catalog/videos, /admin/catalog/ringtones). */
export default function CatalogMediaPage() {
  const { t } = useT();
  return (
    <>
      <PageHeader title={t('xGaps.media.title')} description={t('xGaps.media.subtitle')} />
      <Tabs defaultValue="videos">
        <TabsList>
          <TabsTrigger value="videos">{t('xGaps.media.videos')}</TabsTrigger>
          <TabsTrigger value="ringtones">{t('xGaps.media.ringtones')}</TabsTrigger>
        </TabsList>
        <TabsContent value="videos">
          <VideosTab />
        </TabsContent>
        <TabsContent value="ringtones">
          <RingtonesTab />
        </TabsContent>
      </Tabs>
    </>
  );
}

function VideosTab() {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin-videos'],
    queryFn: () => gapsApi().videos(),
    refetchInterval: (query) => (query.state.data?.some(isVideoFileBusy) ? 15_000 : false),
  });
  const [editing, setEditing] = useState<AdminVideo | 'new' | null>(null);
  const [watching, setWatching] = useState<AdminVideo | null>(null);
  const write = can('catalog.write');
  const setStatus = async (v: AdminVideo, status: 'published' | 'taken_down') => {
    try {
      const r = await gapsApi().patchVideo(v.id, { status });
      toast.success(
        status === 'taken_down'
          ? t('xGaps.media.hidden')
          : r?.status === 'scheduled'
            ? t('xGaps.media.publishQueued')
            : t('xGaps.media.published'),
      );
      await qc.invalidateQueries({ queryKey: ['admin-videos'] });
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <DataTable<AdminVideo>
        label={t('xGaps.media.videos')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        getRowId={(v) => v.id}
        searchText={(v) => `${v.title} ${v.artist}`}
        storageKey="admin-videos"
        initialSort={{ id: 'created', dir: 'desc' }}
        toolbar={
          write && (
            <Button onClick={() => setEditing('new')}>
              <Plus /> {t('xGaps.media.addVideo')}
            </Button>
          )
        }
        filters={[
          {
            id: 'status',
            label: t('cols.status'),
            options: (
              ['published', 'scheduled', 'in_review', 'draft', 'rejected', 'taken_down'] as const
            ).map((s) => ({
              value: s,
              label: t(`xGaps.media.status.${s}`),
            })),
            predicate: (v, val) => v.status === val,
          },
        ]}
        columns={[
          {
            id: 'title',
            header: t('cols.title'),
            primary: true,
            sortValue: (v) => v.title,
            cell: (v) => (
              <span className="flex items-center gap-3">
                <Thumb url={v.thumbnailUrl} className="h-10 w-[4.5rem]" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium text-fg">
                    {v.title}
                    {v.explicit && <Badge className="ml-2 px-1 py-0 text-[10px]">E</Badge>}
                  </span>
                  <span className="text-xs text-fg-subtle">{v.artist}</span>
                </span>
              </span>
            ),
          },
          {
            id: 'type',
            header: t('cols.type'),
            cell: (v) => <Badge>{t(`xGaps.media.types.${v.type as 'other'}`)}</Badge>,
            hideOnMobile: true,
          },
          {
            id: 'source',
            header: t('xGaps.media.source'),
            cell: (v) =>
              v.source === 'youtube' && v.youtubeVideoId ? (
                <a
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.youtubeVideoId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Youtube className="size-3.5" /> YouTube
                </a>
              ) : (
                <span className="inline-flex items-center gap-1 text-fg-muted">
                  <Film className="size-3.5" /> {t('xGaps.media.uploaded')}
                </span>
              ),
          },
          {
            id: 'views',
            header: t('xGaps.media.views'),
            align: 'right',
            sortValue: (v) => v.viewCount,
            cell: (v) => formatCompact(v.viewCount, locale),
            hideOnMobile: true,
          },
          {
            id: 'created',
            header: t('cols.created'),
            sortValue: (v) => v.createdAt,
            cell: (v) => formatDate(v.createdAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (v) => (
              <span className="flex max-w-64 flex-col items-start gap-1">
                <StatusBadge status={v.status} />
                <FileNotices video={v} />
              </span>
            ),
          },
        ]}
        rowActions={(v) => (
          <>
            {v.source === 'upload' && (
              <Button
                size="icon-sm"
                variant="ghost"
                title={t('xGaps.media.watch')}
                aria-label={`${t('xGaps.media.watch')}: ${v.title}`}
                onClick={() => setWatching(v)}
              >
                <Play />
              </Button>
            )}
            {write && (
              <>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t('common.edit')}
                  aria-label={`${t('common.edit')}: ${v.title}`}
                  onClick={() => setEditing(v)}
                >
                  <Pencil />
                </Button>
                {videoStatusAction(v.status) === 'hide' && (
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    onClick={() => void setStatus(v, 'taken_down')}
                  >
                    <EyeOff /> {t('xGaps.media.hide')}
                  </Button>
                )}
                {videoStatusAction(v.status) === 'publish' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void setStatus(v, 'published')}
                  >
                    <Send /> {t('xGaps.media.publish')}
                  </Button>
                )}
              </>
            )}
          </>
        )}
      />
      {watching && <WatchDialog video={watching} onClose={() => setWatching(null)} />}
      {editing && (
        <VideoDialog
          key={editing === 'new' ? 'new' : editing.id}
          video={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** Yuklangan klipni koʻrish. Havola imzolangan va qisqa muddatli — har ochilganda yangisi olinadi. */
function WatchDialog({ video, onClose }: { video: AdminVideo; onClose: () => void }) {
  const { t } = useT();
  const q = useQuery({
    queryKey: ['admin-video-preview', video.id],
    queryFn: () => gapsApi().videoPreview(video.id),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={video.title} description={video.artist} className="max-w-2xl">
        {q.error ? (
          <Callout tone="warning">
            {errorCode(q.error) === 'VIDEO_NOT_READY'
              ? t('xGaps.media.watchNotReady')
              : errorText(q.error, t)}
          </Callout>
        ) : (
          <VideoPreview
            src={q.data?.url ?? null}
            label={video.title}
            errorLabel={t('xGaps.media.watchFailed')}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Fayl holati: tayyor boʻlgach eʼlon qilinadi, almashtirish jarayoni yoki xatosi. */
function FileNotices({ video }: { video: AdminVideo }) {
  const { t } = useT();
  return videoFileNotices(video).map((n) => (
    <span
      key={n}
      className={`text-xs ${n === 'publishBlocked' || n === 'replaceFailed' ? 'text-red-300' : 'text-fg-subtle'}`}
    >
      {t(`xGaps.media.notice.${n}`, {
        file: video.replacement?.fileName ?? '',
        code: video.replacement?.error ?? video.processingError ?? '',
      })}
    </span>
  ));
}

/** Kichik muqova (roʻyxat va tahrirlash oynasi uchun); rasm boʻlmasa — belgi. */
function Thumb({ url, className }: { url: string | null; className: string }) {
  return url ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      className={`${className} shrink-0 rounded-md border border-line object-cover`}
    />
  ) : (
    <span
      className={`${className} grid shrink-0 place-items-center rounded-md border border-line text-fg-subtle`}
    >
      <Film className="size-4" />
    </span>
  );
}

/** Qoʻshish va tahrirlash bitta oynada (`video` berilsa — tahrirlash). */
function VideoDialog({ video, onClose }: { video: AdminVideo | null; onClose: () => void }) {
  const { t } = useT();
  const qc = useQueryClient();
  const oldUrl = video?.youtubeVideoId
    ? `https://www.youtube.com/watch?v=${video.youtubeVideoId}`
    : '';
  const [f, setF] = useState({
    title: video?.title ?? '',
    type: video?.type ?? 'music_video',
    artist: (video?.artistId
      ? { id: video.artistId, name: video.artist }
      : null) as PickOption | null,
    track: (video?.trackId
      ? { id: video.trackId, name: video.trackTitle ?? '—' }
      : null) as PickOption | null,
    source: (video?.source === 'upload' ? 'upload' : 'youtube') as 'youtube' | 'upload',
    youtubeUrl: oldUrl,
    explicit: video?.explicit ?? false,
    publish: false,
  });
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const ytOk = f.source !== 'youtube' || YT.test(f.youtubeUrl.trim());
  // Leybl nomidagi videoda sanʼatkor boʻlmaydi — maydon koʻrsatilmaydi.
  const labelOwned = !!video && !video.artistId;
  const valid =
    f.title.trim().length > 0 &&
    (!!f.artist || labelOwned) &&
    (f.source === 'youtube' ? ytOk && !!f.youtubeUrl.trim() : !!file || !!video);
  const close = () => {
    onClose();
  };
  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      let originalAssetId: string | undefined;
      let thumbnailAssetId: string | undefined;
      if (f.source === 'upload' && file) {
        setProgress(0);
        originalAssetId = await gapsApi().uploadMedia('video', file, (p) => setProgress(p));
      }
      if (thumb) thumbnailAssetId = await gapsApi().uploadMedia('cover', thumb);
      if (video) {
        const url = f.youtubeUrl.trim();
        await gapsApi().patchVideo(video.id, {
          title: f.title.trim(),
          type: f.type,
          explicit: f.explicit,
          trackId: f.track?.id ?? null,
          ...(f.artist && f.artist.id !== video.artistId ? { artistId: f.artist.id } : {}),
          ...(f.source === 'youtube' && url !== oldUrl ? { youtubeUrl: url } : {}),
          ...(thumbnailAssetId ? { thumbnailAssetId } : {}),
        });
        if (originalAssetId) await gapsApi().replaceVideoFile(video.id, originalAssetId);
        toast.success(originalAssetId ? t('xGaps.media.replaceAccepted') : t('common.updated'));
        await qc.invalidateQueries({ queryKey: ['admin-videos'] });
        close();
        return;
      }
      if (!f.artist) return;
      const created = await gapsApi().createVideo({
        title: f.title.trim(),
        type: f.type,
        artistId: f.artist.id,
        ...(f.track ? { trackId: f.track.id } : {}),
        explicit: f.explicit,
        publish: f.publish,
        ...(f.source === 'youtube' ? { youtubeUrl: f.youtubeUrl.trim() } : { originalAssetId }),
        ...(thumbnailAssetId ? { thumbnailAssetId } : {}),
      });
      toast.success(
        created?.status === 'scheduled' ? t('xGaps.media.publishQueued') : t('common.created'),
      );
      await qc.invalidateQueries({ queryKey: ['admin-videos'] });
      close();
    } catch (e) {
      toast.error(errorText(e, t));
      setProgress(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent
        className="sm:max-w-xl"
        title={t(video ? 'xGaps.media.editVideo' : 'xGaps.media.addVideo')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!valid} loading={busy} onClick={() => void submit()}>
              {video ? (
                t('common.save')
              ) : (
                <>
                  <Plus /> {t('common.create')}
                </>
              )}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={t('cols.title')}>
            <Input
              value={f.title}
              maxLength={255}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('cols.type')}>
              <Select
                value={f.type}
                onValueChange={(v) => setF({ ...f, type: v })}
                options={VIDEO_TYPES.map((v) => ({ value: v, label: t(`xGaps.media.types.${v}`) }))}
              />
            </Field>
            {!labelOwned && (
              <Field label={t('cols.artist')}>
                <EntityPicker
                  kind="artist"
                  value={f.artist}
                  onChange={(artist) => setF({ ...f, artist })}
                  search={(q) => gapsApi().searchArtists(q)}
                  placeholder={t('xGaps.common.searchArtist')}
                />
              </Field>
            )}
          </div>
          <Field label={t('xGaps.media.track')} optionalLabel={t('common.optional')}>
            <EntityPicker
              kind="track"
              value={f.track}
              onChange={(track) => setF({ ...f, track })}
              search={(q) => gapsApi().searchTracks(q)}
              placeholder={t('xGaps.common.searchTrack')}
            />
          </Field>
          {!video && (
            <Segmented
              label={t('xGaps.media.source')}
              value={f.source}
              onChange={(v) => setF({ ...f, source: v as 'youtube' | 'upload' })}
              options={[
                { value: 'youtube', label: 'YouTube' },
                { value: 'upload', label: t('xGaps.media.uploadFile') },
              ]}
            />
          )}
          {f.source === 'youtube' ? (
            <Field
              label={t('xGaps.media.youtubeUrl')}
              error={f.youtubeUrl && !ytOk ? t('xGaps.media.youtubeInvalid') : undefined}
            >
              <Input
                inputMode="url"
                value={f.youtubeUrl}
                placeholder="https://www.youtube.com/watch?v=…"
                onChange={(e) => setF({ ...f, youtubeUrl: e.target.value })}
              />
            </Field>
          ) : video?.status === 'in_review' ? (
            <Callout tone="info">{t('xGaps.media.replaceInReview')}</Callout>
          ) : (
            <Field
              label={t(video ? 'xGaps.media.replaceFile' : 'xGaps.media.videoFile')}
              hint={t(video ? 'xGaps.media.replaceHint' : 'xGaps.media.videoHint')}
              optionalLabel={video ? t('common.optional') : undefined}
            >
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-sm text-fg-muted hover:border-accent/50">
                <Upload className="size-4" />{' '}
                <span className="truncate">{file?.name ?? t('xGaps.common.chooseFile')}</span>
                <input
                  type="file"
                  className="sr-only"
                  accept="video/mp4,video/quicktime,.mp4,.mov"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </Field>
          )}
          {video && <FileNotices video={video} />}
          <div>
            {thumb ? (
              <FilePreview
                file={thumb}
                label={t('xGaps.media.thumbnail')}
                width={640}
                height={360}
                className="mb-2 aspect-video w-48 rounded-md border border-line"
              />
            ) : (
              video && <Thumb url={video.thumbnailUrl} className="mb-2 aspect-video w-48" />
            )}
            <Field label={t('xGaps.media.thumbnail')} optionalLabel={t('common.optional')}>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-sm text-fg-muted hover:border-accent/50">
                <Upload className="size-4" />{' '}
                <span className="truncate">{thumb?.name ?? t('xGaps.common.chooseFile')}</span>
                <input
                  type="file"
                  className="sr-only"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setThumb(e.target.files?.[0] ?? null)}
                />
              </label>
            </Field>
          </div>
          {progress !== null && <Progress value={progress} label={t('xGaps.common.uploading')} />}
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-sm text-fg-muted">
              <Checkbox
                checked={f.explicit}
                onCheckedChange={(v) => setF({ ...f, explicit: v === true })}
                aria-label={t('xGaps.media.explicit')}
              />{' '}
              {t('xGaps.media.explicit')}
            </label>
            {!video && (
              <label className="flex items-center gap-2 text-sm text-fg-muted">
                <Checkbox
                  checked={f.publish}
                  onCheckedChange={(v) => setF({ ...f, publish: v === true })}
                  aria-label={t('xGaps.media.publishNow')}
                />{' '}
                {t('xGaps.media.publishNow')}
              </label>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RingtonesTab() {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-ringtones'], queryFn: () => gapsApi().ringtones() });
  const write = can('catalog.write');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AdminRingtone | null>(null);
  const empty = {
    title: '',
    track: null as PickOption | null,
    start: '0:30',
    duration: '30',
    publish: false,
  };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const openForm = (r: AdminRingtone | null) => {
    setEditing(r);
    setF(
      r
        ? {
            title: r.title,
            track: { id: r.trackId ?? '', name: r.trackTitle ?? r.artist },
            start: clock(r.startMs),
            duration: String(Math.round(r.durationMs / 1000)),
            publish: false,
          }
        : empty,
    );
    setOpen(true);
  };
  const startMs = parseClock(f.start);
  const durSec = Number(f.duration);
  const durOk = Number.isInteger(durSec) && durSec >= 5 && durSec <= 40;
  const valid = f.title.trim().length > 0 && !!f.track && startMs !== null && durOk;
  const setStatus = async (r: AdminRingtone, status: 'published' | 'taken_down') => {
    try {
      await gapsApi().patchRingtone(r.id, { status });
      toast.success(status === 'published' ? t('xGaps.media.published') : t('xGaps.media.hidden'));
      await qc.invalidateQueries({ queryKey: ['admin-ringtones'] });
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const submit = async () => {
    if (!valid || !f.track || startMs === null) return;
    setBusy(true);
    try {
      const cut = { title: f.title.trim(), startMs, durationMs: durSec * 1000 };
      if (editing) await gapsApi().patchRingtone(editing.id, cut);
      else await gapsApi().createRingtone({ ...cut, trackId: f.track.id, publish: f.publish });
      toast.success(t(editing ? 'common.updated' : 'common.created'));
      setOpen(false);
      setF(empty);
      await qc.invalidateQueries({ queryKey: ['admin-ringtones'] });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DataTable<AdminRingtone>
        label={t('xGaps.media.ringtones')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        getRowId={(r) => r.id}
        searchText={(r) => `${r.title} ${r.artist}`}
        storageKey="admin-ringtones"
        toolbar={
          write && (
            <Button onClick={() => openForm(null)}>
              <Plus /> {t('xGaps.media.addRingtone')}
            </Button>
          )
        }
        columns={[
          {
            id: 'title',
            header: t('cols.title'),
            primary: true,
            sortValue: (r) => r.title,
            cell: (r) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">{r.title}</span>
                <span className="text-xs text-fg-subtle">{r.artist}</span>
              </span>
            ),
          },
          {
            id: 'segment',
            header: t('xGaps.media.segment'),
            cell: (r) => (
              <span className="font-mono text-xs text-fg-muted">
                {clock(r.startMs)} – {clock(r.startMs + r.durationMs)}
              </span>
            ),
          },
          {
            id: 'downloads',
            header: t('xGaps.media.downloads'),
            align: 'right',
            sortValue: (r) => r.downloadCount,
            cell: (r) => formatCompact(r.downloadCount, locale),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (r) => <StatusBadge status={r.status} />,
          },
        ]}
        rowActions={(r) =>
          write && (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                title={t('common.edit')}
                aria-label={`${t('common.edit')}: ${r.title}`}
                onClick={() => openForm(r)}
              >
                <Pencil />
              </Button>
              {r.status === 'published' ? (
                <Button
                  size="sm"
                  variant="danger-ghost"
                  onClick={() => void setStatus(r, 'taken_down')}
                >
                  <EyeOff /> {t('xGaps.media.hide')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void setStatus(r, 'published')}
                >
                  <Send /> {t('xGaps.media.publish')}
                </Button>
              )}
            </>
          )
        }
      />
      <Dialog open={open} onOpenChange={(o) => !o && !busy && setOpen(false)}>
        <DialogContent
          title={t(editing ? 'xGaps.media.editRingtone' : 'xGaps.media.addRingtone')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!valid} loading={busy} onClick={() => void submit()}>
                {!editing && <Bell />} {t(editing ? 'common.save' : 'common.create')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field label={t('cols.title')}>
              <Input
                value={f.title}
                maxLength={255}
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            </Field>
            <Field label={t('xGaps.media.track')}>
              {editing ? (
                <Input value={f.track?.name ?? ''} disabled />
              ) : (
                <EntityPicker
                  kind="track"
                  value={f.track}
                  onChange={(track) => setF({ ...f, track })}
                  search={(q) => gapsApi().searchTracks(q)}
                  placeholder={t('xGaps.common.searchTrack')}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field
                label={t('xGaps.media.start')}
                hint="m:ss"
                error={startMs === null ? t('xGaps.media.startInvalid') : undefined}
              >
                <Input
                  value={f.start}
                  inputMode="numeric"
                  onChange={(e) => setF({ ...f, start: e.target.value })}
                />
              </Field>
              <Field
                label={t('xGaps.media.duration')}
                hint={t('xGaps.media.durationHint')}
                error={!durOk ? t('xGaps.media.durationHint') : undefined}
              >
                <Input
                  value={f.duration}
                  inputMode="numeric"
                  onChange={(e) =>
                    setF({ ...f, duration: e.target.value.replace(/\D/g, '').slice(0, 2) })
                  }
                />
              </Field>
            </div>
            <Callout tone="info">
              {t(editing ? 'xGaps.media.recutNote' : 'xGaps.media.ringtoneNote')}
            </Callout>
            {!editing && (
              <label className="flex items-center gap-2 text-sm text-fg-muted">
                <Checkbox
                  checked={f.publish}
                  onCheckedChange={(v) => setF({ ...f, publish: v === true })}
                  aria-label={t('xGaps.media.publishNow')}
                />{' '}
                {t('xGaps.media.publishNow')}
              </label>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
