'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, EyeOff, Film, Plus, Send, Upload, Youtube } from 'lucide-react';
import { VIDEO_TYPES } from '@zornavo/shared';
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
  formatCompact,
  formatDate,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi, type AdminRingtone, type AdminVideo, type PickOption } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { EntityPicker } from '@/components/entity-picker';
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
  const stepUp = useStepUp();
  const q = useQuery({ queryKey: ['admin-videos'], queryFn: () => gapsApi().videos() });
  const [creating, setCreating] = useState(false);
  const write = can('catalog.write');
  const setStatus = async (v: AdminVideo, status: 'published' | 'taken_down') => {
    if (!(await stepUp('catalog.write'))) return;
    try {
      await gapsApi().patchVideo(v.id, { status });
      toast.success(status === 'published' ? t('xGaps.media.published') : t('xGaps.media.hidden'));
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
            <Button onClick={() => setCreating(true)}>
              <Plus /> {t('xGaps.media.addVideo')}
            </Button>
          )
        }
        filters={[
          {
            id: 'status',
            label: t('cols.status'),
            options: ['published', 'draft', 'taken_down'].map((s) => ({
              value: s,
              label: t(`xGaps.media.status.${s as 'draft'}`),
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
              <span className="flex flex-col">
                <span className="font-medium text-fg">
                  {v.title}
                  {v.explicit && <Badge className="ml-2 px-1 py-0 text-[10px]">E</Badge>}
                </span>
                <span className="text-xs text-fg-subtle">{v.artist}</span>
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
              <StatusBadge status={v.status === 'taken_down' ? 'taken_down' : v.status} />
            ),
          },
        ]}
        rowActions={(v) =>
          write &&
          (v.status === 'published' ? (
            <Button
              size="sm"
              variant="danger-ghost"
              onClick={() => void setStatus(v, 'taken_down')}
            >
              <EyeOff /> {t('xGaps.media.hide')}
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => void setStatus(v, 'published')}>
              <Send /> {t('xGaps.media.publish')}
            </Button>
          ))
        }
      />
      <CreateVideoDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function CreateVideoDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const empty = {
    title: '',
    type: 'music_video',
    artist: null as PickOption | null,
    track: null as PickOption | null,
    source: 'youtube' as 'youtube' | 'upload',
    youtubeUrl: '',
    explicit: false,
    publish: false,
  };
  const [f, setF] = useState(empty);
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const ytOk = f.source !== 'youtube' || YT.test(f.youtubeUrl.trim());
  const valid =
    f.title.trim().length > 0 &&
    !!f.artist &&
    (f.source === 'youtube' ? ytOk && !!f.youtubeUrl.trim() : !!file);
  const close = () => {
    setF(empty);
    setFile(null);
    setThumb(null);
    setProgress(null);
    onClose();
  };
  const submit = async () => {
    if (!valid || !f.artist || !(await stepUp('catalog.write'))) return;
    setBusy(true);
    try {
      let originalAssetId: string | undefined;
      let thumbnailAssetId: string | undefined;
      if (f.source === 'upload' && file) {
        setProgress(0);
        originalAssetId = await gapsApi().uploadMedia('video', file, (p) => setProgress(p));
      }
      if (thumb) thumbnailAssetId = await gapsApi().uploadMedia('cover', thumb);
      await gapsApi().createVideo({
        title: f.title.trim(),
        type: f.type,
        artistId: f.artist.id,
        ...(f.track ? { trackId: f.track.id } : {}),
        explicit: f.explicit,
        publish: f.publish,
        ...(f.source === 'youtube' ? { youtubeUrl: f.youtubeUrl.trim() } : { originalAssetId }),
        ...(thumbnailAssetId ? { thumbnailAssetId } : {}),
      });
      toast.success(t('common.created'));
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
    <Dialog open={open} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent
        className="sm:max-w-xl"
        title={t('xGaps.media.addVideo')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!valid} loading={busy} onClick={() => void submit()}>
              <Plus /> {t('common.create')}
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
            <Field label={t('cols.artist')}>
              <EntityPicker
                kind="artist"
                value={f.artist}
                onChange={(artist) => setF({ ...f, artist })}
                search={(q) => gapsApi().searchArtists(q)}
                placeholder={t('xGaps.common.searchArtist')}
              />
            </Field>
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
          <Segmented
            label={t('xGaps.media.source')}
            value={f.source}
            onChange={(v) => setF({ ...f, source: v as 'youtube' | 'upload' })}
            options={[
              { value: 'youtube', label: 'YouTube' },
              { value: 'upload', label: t('xGaps.media.uploadFile') },
            ]}
          />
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
          ) : (
            <Field label={t('xGaps.media.videoFile')} hint={t('xGaps.media.videoHint')}>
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
            <label className="flex items-center gap-2 text-sm text-fg-muted">
              <Checkbox
                checked={f.publish}
                onCheckedChange={(v) => setF({ ...f, publish: v === true })}
                aria-label={t('xGaps.media.publishNow')}
              />{' '}
              {t('xGaps.media.publishNow')}
            </label>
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
  const stepUp = useStepUp();
  const q = useQuery({ queryKey: ['admin-ringtones'], queryFn: () => gapsApi().ringtones() });
  const write = can('catalog.write');
  const [open, setOpen] = useState(false);
  const empty = {
    title: '',
    track: null as PickOption | null,
    start: '0:30',
    duration: '30',
    publish: false,
  };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const startMs = parseClock(f.start);
  const durSec = Number(f.duration);
  const durOk = Number.isInteger(durSec) && durSec >= 5 && durSec <= 40;
  const valid = f.title.trim().length > 0 && !!f.track && startMs !== null && durOk;
  const setStatus = async (r: AdminRingtone, status: 'published' | 'taken_down') => {
    if (!(await stepUp('catalog.write'))) return;
    try {
      await gapsApi().patchRingtone(r.id, { status });
      toast.success(status === 'published' ? t('xGaps.media.published') : t('xGaps.media.hidden'));
      await qc.invalidateQueries({ queryKey: ['admin-ringtones'] });
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const submit = async () => {
    if (!valid || !f.track || startMs === null || !(await stepUp('catalog.write'))) return;
    setBusy(true);
    try {
      await gapsApi().createRingtone({
        title: f.title.trim(),
        trackId: f.track.id,
        startMs,
        durationMs: durSec * 1000,
        publish: f.publish,
      });
      toast.success(t('common.created'));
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
            <Button onClick={() => setOpen(true)}>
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
          write &&
          (r.status === 'published' ? (
            <Button
              size="sm"
              variant="danger-ghost"
              onClick={() => void setStatus(r, 'taken_down')}
            >
              <EyeOff /> {t('xGaps.media.hide')}
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => void setStatus(r, 'published')}>
              <Send /> {t('xGaps.media.publish')}
            </Button>
          ))
        }
      />
      <Dialog open={open} onOpenChange={(o) => !o && !busy && setOpen(false)}>
        <DialogContent
          title={t('xGaps.media.addRingtone')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!valid} loading={busy} onClick={() => void submit()}>
                <Bell /> {t('common.create')}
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
              <EntityPicker
                kind="track"
                value={f.track}
                onChange={(track) => setF({ ...f, track })}
                search={(q) => gapsApi().searchTracks(q)}
                placeholder={t('xGaps.common.searchTrack')}
              />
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
            <Callout tone="info">{t('xGaps.media.ringtoneNote')}</Callout>
            <label className="flex items-center gap-2 text-sm text-fg-muted">
              <Checkbox
                checked={f.publish}
                onCheckedChange={(v) => setF({ ...f, publish: v === true })}
                aria-label={t('xGaps.media.publishNow')}
              />{' '}
              {t('xGaps.media.publishNow')}
            </label>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
