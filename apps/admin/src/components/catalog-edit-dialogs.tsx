'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { COVER_MIN_SIZE, isrcSchema } from '@zornavo/shared';
import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  FileDrop,
  Input,
  UploadRow,
  readImageSize,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { saveWhenCoverReady } from '@/lib/api-ext/catalog-edit';
import { errorText } from '@/lib/api-ext/error-text';
import { releaseUploadApi } from '@/lib/api-ext/release-upload';
import type { CatalogAlbum, CatalogTrack } from '@/lib/mock-data';

function EditShell({
  open,
  title,
  description,
  busy,
  disabled,
  onSave,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  busy: boolean;
  disabled?: boolean;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={title}
        description={description}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button disabled={busy || disabled} onClick={onSave}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

interface NewCover {
  file: File;
  url: string;
  uploadId: string | null;
  status: 'uploading' | 'done' | 'error';
  progress: number;
}

/** Katalog → Albomlar: chiqqan relizning nomi va muqovasi. */
export function EditAlbumDialog({
  album,
  onClose,
}: {
  album: CatalogAlbum | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const [title, setTitle] = useState(album?.title ?? '');
  const [cover, setCover] = useState<NewCover | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const url = cover?.url;
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  useEffect(() => () => abort.current?.abort(), []);
  if (!album) return null;

  const upload = async (file: File) => {
    setCoverError(null);
    const { width, height } = await readImageSize(file).catch(() => ({ width: 0, height: 0 }));
    if (width !== height || width < COVER_MIN_SIZE) {
      setCoverError(t('xUpload.errors.coverSize', { size: COVER_MIN_SIZE, w: width, h: height }));
      return;
    }
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setCover({
      file,
      url: URL.createObjectURL(file),
      uploadId: null,
      status: 'uploading',
      progress: 0,
    });
    const patch = (p: Partial<NewCover>) =>
      setCover((c) => (c?.file === file ? { ...c, ...p } : c));
    try {
      const uploadId = await releaseUploadApi().upload(
        'cover',
        file,
        (progress) => patch({ progress }),
        ctl.signal,
      );
      patch({ status: 'done', uploadId, progress: 1 });
    } catch (e) {
      if (ctl.signal.aborted) return;
      patch({ status: 'error' });
      setCoverError(errorText(e, t));
    }
  };

  const name = title.trim();
  const save = async () => {
    const patch = {
      ...(name !== album.title ? { title: name } : {}),
      ...(cover?.uploadId ? { coverUploadId: cover.uploadId } : {}),
    };
    if (!Object.keys(patch).length) return onClose();
    setBusy(true);
    setCoverError(null);
    try {
      await saveWhenCoverReady(() => getApi().update('albums', album.id, patch), {
        onWait: () => setWaiting(true),
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['res', 'albums'] }),
        qc.invalidateQueries({ queryKey: ['res', 'tracks'] }),
      ]);
      toast.success(t('xUpload.edit.saved'));
      onClose();
    } catch (e) {
      setCoverError(errorText(e, t));
    } finally {
      setBusy(false);
      setWaiting(false);
    }
  };
  const shown = cover?.url ?? album.coverUrl;

  return (
    <EditShell
      open
      title={t('xUpload.edit.album')}
      description={t('xUpload.edit.albumHint')}
      busy={busy}
      disabled={!name || (!!cover && cover.status !== 'done')}
      onSave={() => void save()}
      onClose={onClose}
    >
      <div className="space-y-4">
        <Field
          label={t('xUpload.releaseTitle')}
          error={name ? undefined : t('xUpload.errors.title')}
        >
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="space-y-3">
          <p className="text-sm font-medium text-fg">{t('xUpload.cover')}</p>
          {shown && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={shown}
              alt={t('xUpload.cover')}
              className="size-32 rounded-xl border border-line object-cover"
            />
          )}
          {cover && (
            <UploadRow
              name={cover.file.name}
              size={cover.file.size}
              status={cover.status}
              progress={cover.progress}
              onRetry={() => void upload(cover.file)}
            />
          )}
          {!busy && (
            <FileDrop
              kind="cover"
              compact
              title={t('xUpload.coverChange')}
              onFiles={([f]) => f && void upload(f)}
            />
          )}
          <p className="text-xs text-fg-muted">
            {t('xUpload.coverHint', { size: COVER_MIN_SIZE })}
          </p>
          {waiting && <Callout>{t('xUpload.edit.coverWait')}</Callout>}
          {coverError && <Callout tone="danger">{coverError}</Callout>}
        </div>
      </div>
    </EditShell>
  );
}

/** Katalog → Treklar: qo'shiq nomi, ISRC va 18+ belgisi. */
export function EditTrackDialog({
  track,
  onClose,
}: {
  track: CatalogTrack | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const [title, setTitle] = useState(track?.title ?? '');
  const [isrc, setIsrc] = useState(track?.isrc ?? '');
  const [explicit, setExplicit] = useState(track?.explicit ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!track) return null;
  const name = title.trim();
  const code = isrc.trim().toUpperCase().replace(/-/g, '');
  const isrcChanged = code !== track.isrc;
  const isrcOk = !isrcChanged || isrcSchema.safeParse(code).success;

  const save = async () => {
    const patch = {
      ...(name !== track.title ? { title: name } : {}),
      ...(isrcChanged ? { isrc: code } : {}),
      ...(explicit !== track.explicit ? { explicit } : {}),
    };
    if (!Object.keys(patch).length) return onClose();
    setBusy(true);
    setError(null);
    try {
      await getApi().update('tracks', track.id, patch);
      await qc.invalidateQueries({ queryKey: ['res', 'tracks'] });
      toast.success(t('xUpload.edit.saved'));
      onClose();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <EditShell
      open
      title={t('xUpload.edit.track')}
      busy={busy}
      disabled={!name || !isrcOk}
      onSave={() => void save()}
      onClose={onClose}
    >
      <div className="space-y-4">
        <Field
          label={t('xUpload.trackTitle')}
          error={name ? undefined : t('xUpload.errors.trackTitle')}
        >
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="ISRC" error={isrcOk ? undefined : t('xUpload.errors.isrc')}>
          <Input value={isrc} maxLength={15} onChange={(e) => setIsrc(e.target.value)} />
        </Field>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-fg-muted">
          <Checkbox checked={explicit} onCheckedChange={(v) => setExplicit(v === true)} />
          {t('xUpload.explicit')}
        </label>
        {error && <Callout tone="danger">{error}</Callout>}
      </div>
    </EditShell>
  );
}
