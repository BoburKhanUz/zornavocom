'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Film, ImageIcon, RefreshCw, Send, Trash2, Youtube } from 'lucide-react';
import {
  VIDEO_TYPES,
  videoFileNotices,
  type StudioVideo,
  type StudioVideoCreate,
  type VideoType,
} from '@zornavo/shared';
import {
  Button,
  Callout,
  Checkbox,
  ConfirmDialog,
  DefinitionList,
  Field,
  FileDrop,
  Input,
  Select,
  Sheet,
  StatusBadge,
  Textarea,
  UploadRow,
  formatCompact,
  formatDateTime,
  toast,
  type UploadStatus,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { studioUpload } from '@/lib/upload';
import { useSession } from '@/components/session';
import {
  canReplaceFile,
  canSubmit,
  formatMs,
  isEditableStatus,
  parseYoutubeId,
} from '@/lib/media-extras';

type Upload = {
  name: string;
  size: number;
  status: UploadStatus;
  progress: number;
  uploadId?: string;
};
const NONE = '__none';

/** Klip yaratish/tahrirlash paneli: manba (fayl/YouTube), muqova, trek va relizga bog'lash, moderatsiyaga yuborish. */
export function VideoSheet({
  open,
  video,
  canUpload,
  onClose,
}: {
  open: boolean;
  video: StudioVideo | null;
  canUpload: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const { mode, ctx } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const isNew = !video;
  const editable = isNew || isEditableStatus(video.status);
  const tracks = useQuery({
    queryKey: ['ringtone-source-tracks', mode],
    queryFn: () => api.ringtoneSourceTracks(mode),
    enabled: open && editable,
    staleTime: 60_000,
  });

  const [source, setSource] = useState<'upload' | 'youtube'>(
    video?.source === 'youtube' ? 'youtube' : 'upload',
  );
  const [title, setTitle] = useState(video?.title ?? '');
  const [description, setDescription] = useState(video?.description ?? '');
  const [type, setType] = useState<VideoType>(video?.type ?? 'music_video');
  const [trackId, setTrackId] = useState(video?.trackId ?? NONE);
  const [albumId, setAlbumId] = useState(video?.albumId ?? NONE);
  const [explicit, setExplicit] = useState(video?.explicit ?? false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [file, setFile] = useState<Upload | null>(null);
  const [thumb, setThumb] = useState<(Upload & { previewUrl: string }) | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [touched, setTouched] = useState(false);

  const releases = useMemo(() => {
    const m = new Map<string, string>();
    for (const tr of tracks.data ?? [])
      if (tr.albumId && tr.albumTitle) m.set(tr.albumId, tr.albumTitle);
    if (video?.albumId && video.albumTitle) m.set(video.albumId, video.albumTitle);
    return [...m].map(([value, label]) => ({ value, label }));
  }, [tracks.data, video]);
  const trackOptions = useMemo(() => {
    const opts = (tracks.data ?? []).map((tr) => ({
      value: tr.id,
      label:
        tr.albumTitle && tr.albumTitle !== tr.title ? `${tr.title} · ${tr.albumTitle}` : tr.title,
    }));
    if (video?.trackId && video.trackTitle && !opts.some((o) => o.value === video.trackId))
      opts.unshift({ value: video.trackId, label: video.trackTitle });
    return opts;
  }, [tracks.data, video]);

  const upload = async (f: File, kind: 'video' | 'thumbnail') => {
    const base = { name: f.name, size: f.size, status: 'uploading' as UploadStatus, progress: 0 };
    const set =
      kind === 'video'
        ? (u: Upload) => setFile(u)
        : (u: Upload) => setThumb({ ...u, previewUrl: URL.createObjectURL(f) });
    set(base);
    try {
      const { uploadId } = await studioUpload({
        file: f,
        kind,
        onProgress: (p) => set({ ...base, progress: p }),
      });
      set({ ...base, status: 'done', progress: 1, uploadId });
    } catch {
      set({ ...base, status: 'error', progress: 0 });
    }
  };

  const ytId = youtubeUrl ? parseYoutubeId(youtubeUrl) : null;
  const ytError =
    touched && source === 'youtube' && isNew && !ytId ? t('videos.youtubeInvalid') : undefined;
  const fileError =
    touched && source === 'upload' && isNew && !file?.uploadId
      ? t('videos.fileRequired')
      : undefined;
  const titleError = touched && !title.trim() ? t('validation.required') : undefined;
  const busyUpload = file?.status === 'uploading' || thumb?.status === 'uploading';

  const invalidate = () => qc.invalidateQueries({ queryKey: ['studio-videos'] });
  const save = useMutation({
    mutationFn: async (): Promise<StudioVideo> => {
      const links = {
        trackId: trackId === NONE ? null : trackId,
        albumId: albumId === NONE ? null : albumId,
      };
      if (isNew) {
        const input: StudioVideoCreate = {
          title: title.trim(),
          description: description.trim() || undefined,
          type,
          explicit,
          trackId: links.trackId ?? undefined,
          albumId: links.albumId ?? undefined,
          thumbnailUploadId: thumb?.uploadId,
          ...(mode === 'label' && ctx.label
            ? { labelId: ctx.label.id }
            : ctx.artist
              ? { artistId: ctx.artist.id }
              : {}),
          ...(source === 'youtube'
            ? { youtubeUrl: youtubeUrl.trim() }
            : { uploadId: file?.uploadId }),
        };
        return api.createVideo(input);
      }
      return api.updateVideo(video.id, {
        title: title.trim(),
        description: description.trim() || null,
        type,
        explicit,
        ...links,
        ...(thumb?.uploadId ? { thumbnailUploadId: thumb.uploadId } : {}),
      });
    },
    onSuccess: (v) => {
      toast.success(isNew ? t('videos.created') : t('videos.saved'));
      void invalidate();
      if (isNew) onClose();
      return v;
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const submit = useMutation({
    mutationFn: () => api.submitVideo(video!.id),
    onSuccess: () => {
      toast.success(t('videos.submitted'));
      void invalidate();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteVideo(video!.id),
    onSuccess: () => {
      toast.success(t('videos.deleted'));
      void invalidate();
      setConfirmDelete(false);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });

  const onSave = () => {
    setTouched(true);
    if (!title.trim() || (isNew && (source === 'youtube' ? !ytId : !file?.uploadId))) return;
    save.mutate();
  };

  const typeOptions = VIDEO_TYPES.map((v) => ({ value: v, label: t(`videos.types.${v}`) }));
  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(o) => !o && onClose()}
        title={isNew ? t('videos.formNew') : editable ? t('videos.formEdit') : video.title}
        description={video ? t(`videos.types.${video.type}`) : t('videos.subtitle')}
        closeLabel={t('common.close')}
        width="max-w-2xl"
        footer={
          <>
            {video && editable && (
              <Button
                variant="danger-ghost"
                onClick={() => setConfirmDelete(true)}
                className="mr-auto"
              >
                <Trash2 /> {t('videos.delete')}
              </Button>
            )}
            {editable && (
              <Button
                variant={isNew ? 'primary' : 'secondary'}
                onClick={onSave}
                loading={save.isPending}
                disabled={busyUpload}
              >
                {t('videos.save')}
              </Button>
            )}
            {video && canSubmit(video, 'video') && (
              <Button onClick={() => submit.mutate()} loading={submit.isPending}>
                <Send /> {t('videos.submit')}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {video && (
            <div className="flex items-start gap-4">
              <Thumb url={thumb?.previewUrl ?? video.thumbnailUrl} className="w-44" />
              <div className="flex min-w-0 flex-col items-start gap-2">
                <div className="flex flex-wrap gap-2">
                  <StatusBadge status={video.status} />
                  <ProcessingBadge state={video.processing} />
                </div>
                {video.processing !== 'ready' && video.processing !== 'none' && (
                  <p className="text-sm text-fg-muted">
                    {t(`videos.processingHelp.${video.processing}`, {
                      code: video.processingError ?? '',
                    })}
                  </p>
                )}
              </div>
            </div>
          )}
          {video && <VideoFileNotices video={video} />}
          {video?.moderationNote &&
            (video.status === 'rejected' ||
              video.status === 'draft' ||
              video.replacement?.state === 'rejected') && (
              <Callout tone="danger" title={t('videos.rejectedNote')}>
                {video.moderationNote}
              </Callout>
            )}
          {video && canUpload && canReplaceFile(video) && <ReplaceFile video={video} />}
          {!editable && video && (
            <DefinitionList
              items={[
                { label: t('videos.track'), value: video.trackTitle ?? '—' },
                { label: t('videos.release'), value: video.albumTitle ?? '—' },
                { label: t('videos.colViews'), value: formatCompact(video.viewCount, locale) },
                {
                  label: t('videos.duration'),
                  value: video.durationSec ? formatMs(video.durationSec * 1000) : '—',
                },
                { label: t('videos.colCreated'), value: formatDateTime(video.createdAt, locale) },
              ]}
            />
          )}
          {editable && (
            <>
              {isNew && (
                <Field label={t('videos.source')}>
                  <div
                    role="radiogroup"
                    aria-label={t('videos.source')}
                    className="grid grid-cols-2 gap-2"
                  >
                    {(['upload', 'youtube'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={source === s}
                        onClick={() => setSource(s)}
                        className={`flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors ${source === s ? 'border-accent bg-accent/10 text-fg' : 'border-line-strong text-fg-muted hover:bg-bg-hover'}`}
                      >
                        {s === 'upload' ? (
                          <Film className="size-4" aria-hidden />
                        ) : (
                          <Youtube className="size-4" aria-hidden />
                        )}
                        {s === 'upload' ? t('videos.sourceUpload') : t('videos.sourceYoutube')}
                      </button>
                    ))}
                  </div>
                </Field>
              )}
              {isNew && source === 'upload' && (
                <Field label={t('videos.file')} hint={t('videos.fileHint')} error={fileError}>
                  {file ? (
                    <UploadRow
                      name={file.name}
                      size={file.size}
                      status={file.status}
                      progress={file.progress}
                      icon={<Film className="size-5" />}
                      onRemove={() => setFile(null)}
                    />
                  ) : (
                    <FileDrop
                      kind="video"
                      onFiles={([f]) => f && void upload(f, 'video')}
                      title={t('videos.file')}
                    />
                  )}
                </Field>
              )}
              {isNew && source === 'youtube' && (
                <Field
                  label={t('videos.youtubeUrl')}
                  hint={t('videos.youtubeHint')}
                  error={ytError}
                >
                  <Input
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://youtu.be/…"
                    inputMode="url"
                    autoComplete="off"
                  />
                </Field>
              )}
              <Field label={t('videos.fieldTitle')} error={titleError}>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('videos.type')}>
                  <Select
                    value={type}
                    onValueChange={(v) => setType(v as VideoType)}
                    options={typeOptions}
                    aria-label={t('videos.type')}
                  />
                </Field>
                <Field label={t('videos.track')} hint={t('videos.linkHint')}>
                  <Select
                    value={trackId}
                    onValueChange={(v) => {
                      setTrackId(v);
                      const tr = tracks.data?.find((x) => x.id === v);
                      if (tr?.albumId && albumId === NONE) setAlbumId(tr.albumId);
                    }}
                    options={[{ value: NONE, label: t('videos.trackNone') }, ...trackOptions]}
                    aria-label={t('videos.track')}
                  />
                </Field>
                <Field label={t('videos.release')}>
                  <Select
                    value={albumId}
                    onValueChange={setAlbumId}
                    options={[{ value: NONE, label: t('videos.releaseNone') }, ...releases]}
                    aria-label={t('videos.release')}
                  />
                </Field>
              </div>
              <Field label={t('videos.description')}>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  maxLength={5000}
                />
              </Field>
              <label className="flex items-start gap-3 text-sm">
                <Checkbox
                  checked={explicit}
                  onCheckedChange={(v) => setExplicit(v === true)}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium text-fg">{t('videos.explicit')}</span>
                  <span className="block text-fg-subtle">{t('videos.explicitHint')}</span>
                </span>
              </label>
              <Field label={t('videos.thumbnail')} hint={t('videos.thumbnailHint')}>
                {thumb ? (
                  <div className="flex items-center gap-3">
                    <Thumb url={thumb.previewUrl} className="w-28" />
                    <div className="min-w-0 flex-1">
                      <UploadRow
                        name={thumb.name}
                        size={thumb.size}
                        status={thumb.status}
                        progress={thumb.progress}
                        icon={<ImageIcon className="size-5" />}
                        onRemove={() => setThumb(null)}
                      />
                    </div>
                  </div>
                ) : (
                  <FileDrop
                    kind="thumbnail"
                    compact
                    onFiles={([f]) => f && void upload(f, 'thumbnail')}
                  />
                )}
              </Field>
              {video && canSubmit(video, 'video') && (
                <p className="text-xs text-fg-subtle">{t('videos.submitHint')}</p>
              )}
            </>
          )}
        </div>
      </Sheet>
      {video && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t('videos.deleteTitle')}
          description={t('videos.deleteBody', { title: video.title })}
          confirmLabel={t('videos.delete')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => remove.mutate()}
          loading={remove.isPending}
        />
      )}
    </>
  );
}

/** Fayl holati: tayyor bo'lgach o'zi e'lon qilinadi, almashtirish jarayoni yoki xatosi. */
function VideoFileNotices({ video }: { video: StudioVideo }) {
  const { t } = useT();
  return videoFileNotices(video).map((n) => (
    <Callout
      key={n}
      tone={
        n === 'publishBlocked' || n === 'replaceFailed'
          ? 'danger'
          : n === 'replaceRejected'
            ? 'warning'
            : 'info'
      }
      title={t(`videos.notice.${n}.title`)}
    >
      {t(`videos.notice.${n}.body`, {
        file: video.replacement?.fileName ?? '',
        code: video.replacement?.error ?? video.processingError ?? '',
      })}
    </Callout>
  ));
}

/** Yuklangan klip faylini almashtirish: avval fayl yuklanadi, keyin alohida tugma bilan tasdiqlanadi. */
function ReplaceFile({ video }: { video: StudioVideo }) {
  const { t } = useT();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<Upload | null>(null);
  const live = !isEditableStatus(video.status);
  const upload = async (f: File) => {
    const base = { name: f.name, size: f.size, status: 'uploading' as UploadStatus, progress: 0 };
    setFile(base);
    try {
      const { uploadId } = await studioUpload({
        file: f,
        kind: 'video',
        onProgress: (p) => setFile({ ...base, progress: p }),
      });
      setFile({ ...base, status: 'done', progress: 1, uploadId });
    } catch {
      setFile({ ...base, status: 'error', progress: 0 });
    }
  };
  const replace = useMutation({
    mutationFn: (uploadId: string) => getApi().replaceVideoFile(video.id, uploadId),
    onSuccess: () => {
      toast.success(live ? t('videos.replace.sentToReview') : t('videos.replace.accepted'));
      setFile(null);
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['studio-videos'] });
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  if (!open)
    return (
      <Button variant="secondary" className="min-h-11 self-start" onClick={() => setOpen(true)}>
        <RefreshCw /> {t('videos.replace.button')}
      </Button>
    );
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <Field
        label={t('videos.replace.title')}
        hint={live ? t('videos.replace.hintLive') : t('videos.replace.hint')}
      >
        {file ? (
          <UploadRow
            name={file.name}
            size={file.size}
            status={file.status}
            progress={file.progress}
            icon={<Film className="size-5" />}
            onRemove={() => setFile(null)}
          />
        ) : (
          <FileDrop
            kind="video"
            onFiles={([f]) => f && void upload(f)}
            title={t('videos.replace.title')}
          />
        )}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={replace.isPending || file?.status === 'uploading'}
          onClick={() => {
            setFile(null);
            setOpen(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button
          className="min-h-11"
          disabled={!file?.uploadId}
          loading={replace.isPending}
          onClick={() => file?.uploadId && replace.mutate(file.uploadId)}
        >
          {t('videos.replace.button')}
        </Button>
      </div>
    </div>
  );
}

export function Thumb({ url, className = 'w-20' }: { url: string | null; className?: string }) {
  return (
    <div
      className={`relative aspect-video shrink-0 overflow-hidden rounded-md bg-white/5 ${className}`}
    >
      {url ? (
        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-fg-subtle">
          <Film className="size-5" aria-hidden />
        </div>
      )}
    </div>
  );
}

export function ProcessingBadge({ state }: { state: StudioVideo['processing'] }) {
  const { t } = useT();
  const tone =
    state === 'ready'
      ? 'success'
      : state === 'failed'
        ? 'danger'
        : state === 'none'
          ? 'neutral'
          : 'info';
  return (
    <StatusBadge
      status={
        tone === 'success'
          ? 'published'
          : tone === 'danger'
            ? 'rejected'
            : tone === 'info'
              ? 'processing'
              : 'draft'
      }
      label={t(`videos.processing.${state}`)}
    />
  );
}
