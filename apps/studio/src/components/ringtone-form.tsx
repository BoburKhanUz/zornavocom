'use client';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileAudio, Music2, Send, Trash2 } from 'lucide-react';
import {
  RINGTONE_MAX_MS,
  RINGTONE_MIN_MS,
  type StudioRingtone,
  type StudioRingtoneCreate,
} from '@zornavo/shared';
import {
  Button,
  Callout,
  ConfirmDialog,
  Field,
  FileDrop,
  Input,
  Select,
  Sheet,
  StatusBadge,
  UploadRow,
  toast,
  type UploadStatus,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { studioUpload } from '@/lib/upload';
import { useSession } from '@/components/session';
import { ProcessingBadge } from '@/components/video-form';
import {
  canSubmit,
  clampRingtoneRange,
  defaultRingtoneRange,
  formatMs,
  isEditableStatus,
  parseTime,
} from '@/lib/media-extras';

type Upload = {
  name: string;
  size: number;
  status: UploadStatus;
  progress: number;
  uploadId?: string;
};

/** Vaqt maydoni: "1:05" yoki soniya; noto'g'ri qiymatda xato ko'rsatadi, to'g'ri bo'lsa ms qaytaradi. */
function TimeInput({
  label,
  valueMs,
  onChange,
  disabled,
}: {
  label: string;
  valueMs: number;
  onChange: (ms: number) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  const [text, setText] = useState(formatMs(valueMs));
  const [error, setError] = useState(false);
  useEffect(() => {
    setText(formatMs(valueMs));
    setError(false);
  }, [valueMs]);
  const commit = () => {
    const ms = parseTime(text);
    if (ms === null) return setError(true);
    setError(false);
    onChange(ms);
  };
  return (
    <Field label={label} error={error ? t('ringtones.timeInvalid') : undefined}>
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        inputMode="numeric"
        disabled={disabled}
        className="tabular-nums"
      />
    </Field>
  );
}

/** Trek bo'ylab tanlangan kesma (vizual) + boshlanish slayderi. */
function RangeBar({
  trackMs,
  startMs,
  durationMs,
  onStart,
  disabled,
}: {
  trackMs: number;
  startMs: number;
  durationMs: number;
  onStart: (ms: number) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  const left = (startMs / trackMs) * 100;
  const width = (durationMs / trackMs) * 100;
  return (
    <div className="flex flex-col gap-2">
      <div className="relative h-10 overflow-hidden rounded-lg bg-white/5" aria-hidden>
        <div className="absolute inset-y-0 flex w-full items-center gap-[2px] px-1">
          {Array.from({ length: 64 }, (_, i) => (
            <span
              key={i}
              className="flex-1 rounded-full bg-white/15"
              style={{ height: `${30 + ((i * 37) % 60)}%` }}
            />
          ))}
        </div>
        <div
          className="absolute inset-y-0 rounded-md border-2 border-accent bg-accent/20"
          style={{ left: `${left}%`, width: `${Math.max(width, 1)}%` }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, trackMs - durationMs)}
        step={500}
        value={startMs}
        onChange={(e) => onStart(Number(e.target.value))}
        disabled={disabled}
        aria-label={t('ringtones.start')}
        className="w-full accent-[var(--color-accent,#facc15)]"
      />
      <div className="flex justify-between text-xs tabular-nums text-fg-subtle">
        <span>0:00</span>
        <span>{t('ringtones.trackLength', { length: formatMs(trackMs) })}</span>
      </div>
    </div>
  );
}

/** Rington yaratish/tahrirlash: o'z trekidan ≤30 s kesma yoki yuklangan fayl; fayllar tayyor bo'lgach moderatsiyaga yuborish. */
export function RingtoneSheet({
  open,
  ringtone,
  onClose,
}: {
  open: boolean;
  ringtone: StudioRingtone | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const { mode, ctx } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const isNew = !ringtone;
  const editable = isNew || isEditableStatus(ringtone.status);
  const tracks = useQuery({
    queryKey: ['ringtone-source-tracks', mode],
    queryFn: () => api.ringtoneSourceTracks(mode),
    enabled: open,
    staleTime: 60_000,
  });

  const [source, setSource] = useState<'track' | 'upload'>(ringtone?.source ?? 'track');
  const [title, setTitle] = useState(ringtone?.title ?? '');
  const [trackId, setTrackId] = useState(ringtone?.trackId ?? '');
  const [startMs, setStartMs] = useState(ringtone?.startMs ?? 0);
  const [durationMs, setDurationMs] = useState(ringtone?.durationMs ?? RINGTONE_MAX_MS);
  const [file, setFile] = useState<Upload | null>(null);
  const [touched, setTouched] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const track = useMemo(
    () => tracks.data?.find((x) => x.id === trackId) ?? null,
    [tracks.data, trackId],
  );
  const trackMs = source === 'track' ? (track?.durationMs ?? null) : null;
  const setRange = (s: number, d: number) => {
    const r = trackMs
      ? clampRingtoneRange(s, d, trackMs)
      : {
          startMs: Math.max(0, s),
          durationMs: Math.min(RINGTONE_MAX_MS, Math.max(RINGTONE_MIN_MS, d)),
        };
    setStartMs(r.startMs);
    setDurationMs(r.durationMs);
  };
  const pickTrack = (id: string) => {
    setTrackId(id);
    const tr = tracks.data?.find((x) => x.id === id);
    if (!tr) return;
    const r = defaultRingtoneRange(tr.durationMs, tr.previewStartMs);
    setStartMs(r.startMs);
    setDurationMs(r.durationMs);
    if (!title.trim()) setTitle(tr.title);
  };

  const upload = async (f: File) => {
    const base = { name: f.name, size: f.size, status: 'uploading' as UploadStatus, progress: 0 };
    setFile(base);
    if (!title.trim()) setTitle(f.name.replace(/\.[^.]+$/, ''));
    try {
      const { uploadId } = await studioUpload({
        file: f,
        kind: 'ringtone',
        onProgress: (p) => setFile({ ...base, progress: p }),
      });
      setFile({ ...base, status: 'done', progress: 1, uploadId });
    } catch {
      setFile({ ...base, status: 'error', progress: 0 });
    }
  };

  const invalidate = () => qc.invalidateQueries({ queryKey: ['studio-ringtones'] });
  const recut = !!ringtone && (ringtone.startMs !== startMs || ringtone.durationMs !== durationMs);
  const save = useMutation({
    mutationFn: async () => {
      if (isNew) {
        const input: StudioRingtoneCreate = {
          title: title.trim(),
          startMs,
          durationMs,
          ...(mode === 'artist' && ctx.artist ? { artistId: ctx.artist.id } : {}),
          ...(source === 'track' ? { trackId } : { uploadId: file?.uploadId }),
        };
        return api.createRingtone(input);
      }
      return api.updateRingtone(ringtone.id, {
        title: title.trim(),
        ...(recut ? { startMs, durationMs } : {}),
      });
    },
    onSuccess: () => {
      toast.success(isNew ? t('ringtones.created') : t('ringtones.saved'));
      void invalidate();
      if (isNew) onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const submit = useMutation({
    mutationFn: () => api.submitRingtone(ringtone!.id),
    onSuccess: () => {
      toast.success(t('ringtones.submitted'));
      void invalidate();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteRingtone(ringtone!.id),
    onSuccess: () => {
      toast.success(t('ringtones.deleted'));
      void invalidate();
      setConfirmDelete(false);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });

  const titleError = touched && !title.trim() ? t('validation.required') : undefined;
  const sourceError =
    touched && isNew
      ? source === 'track'
        ? !trackId
          ? t('ringtones.trackPlaceholder')
          : undefined
        : !file?.uploadId
          ? t('ringtones.fileRequired')
          : undefined
      : undefined;
  const onSave = () => {
    setTouched(true);
    if (!title.trim() || (isNew && (source === 'track' ? !trackId : !file?.uploadId))) return;
    save.mutate();
  };
  const noTracks = tracks.isSuccess && tracks.data.length === 0;
  const rangeDisabled = !editable || (source === 'track' && !trackMs);

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(o) => !o && onClose()}
        title={isNew ? t('ringtones.formNew') : editable ? t('ringtones.formEdit') : ringtone.title}
        description={
          ringtone
            ? ringtone.trackTitle
              ? t('ringtones.fromTrack', { title: ringtone.trackTitle })
              : t('ringtones.uploadedFile')
            : t('ringtones.subtitle')
        }
        closeLabel={t('common.close')}
        width="max-w-2xl"
        footer={
          <>
            {ringtone && editable && (
              <Button
                variant="danger-ghost"
                onClick={() => setConfirmDelete(true)}
                className="mr-auto"
              >
                <Trash2 /> {t('ringtones.delete')}
              </Button>
            )}
            {editable && (
              <Button
                variant={isNew ? 'primary' : 'secondary'}
                onClick={onSave}
                loading={save.isPending}
                disabled={file?.status === 'uploading'}
              >
                {t('ringtones.save')}
              </Button>
            )}
            {ringtone && isEditableStatus(ringtone.status) && (
              <Button
                onClick={() => submit.mutate()}
                loading={submit.isPending}
                disabled={!canSubmit(ringtone, 'ringtone') || recut}
              >
                <Send /> {t('ringtones.submit')}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {ringtone && (
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={ringtone.status} />
              <ProcessingBadge state={ringtone.processing} />
              {ringtone.formats.map((f) => (
                <span
                  key={f}
                  className="rounded bg-white/5 px-1.5 py-0.5 text-xs font-semibold uppercase text-fg-muted"
                >
                  {f}
                </span>
              ))}
            </div>
          )}
          {ringtone?.moderationNote && isEditableStatus(ringtone.status) && (
            <Callout tone="danger" title={t('ringtones.rejectedNote')}>
              {ringtone.moderationNote}
            </Callout>
          )}
          {isNew && (
            <Field label={t('ringtones.source')}>
              <div
                role="radiogroup"
                aria-label={t('ringtones.source')}
                className="grid grid-cols-2 gap-2"
              >
                {(['track', 'upload'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={source === s}
                    onClick={() => setSource(s)}
                    className={`flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors ${source === s ? 'border-accent bg-accent/10 text-fg' : 'border-line-strong text-fg-muted hover:bg-bg-hover'}`}
                  >
                    {s === 'track' ? (
                      <Music2 className="size-4" aria-hidden />
                    ) : (
                      <FileAudio className="size-4" aria-hidden />
                    )}
                    {s === 'track' ? t('ringtones.sourceTrack') : t('ringtones.sourceUpload')}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {isNew && source === 'track' && (
            <Field label={t('ringtones.track')} error={sourceError}>
              {noTracks ? (
                <Callout tone="info">{t('ringtones.noTracks')}</Callout>
              ) : (
                <Select
                  value={trackId}
                  onValueChange={pickTrack}
                  placeholder={t('ringtones.trackPlaceholder')}
                  options={(tracks.data ?? []).map((tr) => ({
                    value: tr.id,
                    label: `${tr.title} · ${formatMs(tr.durationMs)}`,
                  }))}
                  aria-label={t('ringtones.track')}
                />
              )}
            </Field>
          )}
          {isNew && source === 'upload' && (
            <Field label={t('ringtones.file')} hint={t('ringtones.fileHint')} error={sourceError}>
              {file ? (
                <UploadRow
                  name={file.name}
                  size={file.size}
                  status={file.status}
                  progress={file.progress}
                  icon={<FileAudio className="size-5" />}
                  onRemove={() => setFile(null)}
                />
              ) : (
                <FileDrop
                  kind="ringtone"
                  compact
                  onFiles={([f]) => f && void upload(f)}
                  title={t('ringtones.file')}
                />
              )}
            </Field>
          )}
          <Field label={t('ringtones.fieldTitle')} error={titleError}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              disabled={!editable}
            />
          </Field>
          {trackMs ? (
            <RangeBar
              trackMs={trackMs}
              startMs={startMs}
              durationMs={durationMs}
              onStart={(s) => setRange(s, durationMs)}
              disabled={rangeDisabled}
            />
          ) : null}
          <div className="grid grid-cols-3 gap-3">
            <TimeInput
              label={t('ringtones.start')}
              valueMs={startMs}
              onChange={(s) => setRange(s, durationMs)}
              disabled={rangeDisabled}
            />
            <TimeInput
              label={t('ringtones.end')}
              valueMs={startMs + durationMs}
              onChange={(e) => setRange(startMs, e - startMs)}
              disabled={rangeDisabled}
            />
            <Field label={t('ringtones.duration')}>
              <Input
                value={formatMs(durationMs)}
                readOnly
                disabled
                className="tabular-nums"
                aria-live="polite"
              />
            </Field>
          </div>
          <input
            type="range"
            min={RINGTONE_MIN_MS}
            max={trackMs ? Math.min(RINGTONE_MAX_MS, trackMs) : RINGTONE_MAX_MS}
            step={1000}
            value={durationMs}
            onChange={(e) => setRange(startMs, Number(e.target.value))}
            disabled={rangeDisabled}
            aria-label={t('ringtones.duration')}
            className="w-full accent-[var(--color-accent,#facc15)]"
          />
          <p className="text-xs text-fg-subtle">
            {t('ringtones.rangeHint', { min: RINGTONE_MIN_MS / 1000, max: RINGTONE_MAX_MS / 1000 })}
          </p>
          {ringtone && editable && (
            <p className="text-xs text-fg-subtle">
              {recut ? t('ringtones.recutNote') : t('ringtones.submitHint')}
            </p>
          )}
          {ringtone?.previewUrl ? (
            <Field label={t('ringtones.preview')}>
              {/* Faqat API bergan imzolangan havola; foydalanuvchi matni emas. */}
              <audio controls preload="none" src={ringtone.previewUrl} className="w-full" />
            </Field>
          ) : ringtone ? (
            <p className="text-xs text-fg-subtle">{t('ringtones.previewHint')}</p>
          ) : null}
        </div>
      </Sheet>
      {ringtone && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t('ringtones.deleteTitle')}
          description={t('ringtones.deleteBody', { title: ringtone.title })}
          confirmLabel={t('ringtones.delete')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => remove.mutate()}
          loading={remove.isPending}
        />
      )}
    </>
  );
}
