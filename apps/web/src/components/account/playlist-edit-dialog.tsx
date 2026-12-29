'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Camera, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/auth/error-message';
import { Button } from '@/components/ui/button';
import { CoverImage } from '@/components/ui/cover-image';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import type { PlaylistDetail } from '@/lib/api/schemas';
import type { PlaylistPatch } from '@/lib/api/types';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';
import { toast } from '@/stores/toast';
import { ImageCropDialog } from './image-crop-dialog';
import { safeUrl } from '@/lib/utils/safe-url';
import { waitForImage } from './wait-for-image';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, imageSrc, validateImage } from './image-crop';

type Visibility = NonNullable<PlaylistPatch['visibility']>;
const VISIBILITIES: Visibility[] = ['public', 'unlisted', 'private'];
const MB = IMAGE_MAX_BYTES / 1024 / 1024;
const fieldClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-base outline-none placeholder:text-fg-3 focus:border-accent';

export const sharedPlaylistUrl = (origin: string, token: string) =>
  `${origin}/playlist/shared/${encodeURIComponent(token)}`;

/** Pleylistni tahrirlash: nom, tavsif, muqova, kim ko'radi, maxfiy havola va o'chirish (tasdiqlash bilan). */
export function PlaylistEditDialog({
  open,
  onClose,
  playlist,
  queryKey,
}: {
  open: boolean;
  onClose(): void;
  playlist: PlaylistDetail;
  queryKey: readonly unknown[];
}) {
  const t = useTranslations('account.playlistEdit');
  const tp = useTranslations('account.profile');
  const tToast = useTranslations('toast');
  const toMessage = useErrorMessage();
  const qc = useQueryClient();
  const router = useRouter();
  const initialVis: Visibility = playlist.visibility ?? (playlist.isPublic ? 'public' : 'private');
  const [title, setTitle] = useState(playlist.title);
  const [description, setDescription] = useState(playlist.description ?? '');
  const [visibility, setVisibility] = useState<Visibility>(initialVis);
  const [shareToken, setShareToken] = useState(playlist.shareToken ?? null);
  const [coverUrl, setCoverUrl] = useState(playlist.coverUrl);
  // Hozirgina tanlangan muqova: server tayyorlab berguncha ko'rinadi.
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ids = { title: useId(), desc: useId(), vis: useId(), link: useId() };

  useEffect(() => {
    if (!open) return;
    setTitle(playlist.title);
    setDescription(playlist.description ?? '');
    setVisibility(playlist.visibility ?? (playlist.isPublic ? 'public' : 'private'));
    setShareToken(playlist.shareToken ?? null);
    setCoverUrl(playlist.coverUrl);
    setConfirmDelete(false);
    setError(null);
  }, [open, playlist]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: qk.playlists });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) return setError(t('nameRequired'));
    const patch: PlaylistPatch = {};
    if (name !== playlist.title) patch.title = name;
    if ((description.trim() || null) !== (playlist.description ?? null))
      patch.description = description.trim() || null;
    if (visibility !== initialVis) patch.visibility = visibility;
    if (!Object.keys(patch).length) return onClose();
    setSaving(true);
    setError(null);
    try {
      await api.library.updatePlaylist(playlist.id, patch);
      refresh();
      toast({ message: t('saved') });
      onClose();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const pick = (f: File | undefined) => {
    if (!f) return;
    const bad = validateImage(f);
    if (bad)
      return toast({
        message: bad === 'type' ? tp('avatarBadType') : tp('avatarTooBig', { mb: MB }),
        tone: 'error',
      });
    setFile(f);
  };
  const uploadCover = async (blob: Blob) => {
    setUploading(true);
    try {
      const assetId = await api.uploadImage(blob, 'playlist_cover', 'cover.jpg');
      const s = await api.library.setPlaylistCover(playlist.id, assetId);
      setCoverUrl(s.coverUrl);
      setPreview(URL.createObjectURL(blob));
      setFile(null);
      refresh();
      if (!s.coverUrl)
        void waitForImage(
          () => api.playlist(playlist.id),
          (p) => p.coverUrl,
        ).then((p) => p && refresh());
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    } finally {
      setUploading(false);
    }
  };
  const removeCover = async () => {
    try {
      const s = await api.library.setPlaylistCover(playlist.id, null);
      setPreview(null);
      setCoverUrl(s.coverUrl);
      refresh();
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    }
  };
  const link = shareToken
    ? sharedPlaylistUrl(typeof location === 'undefined' ? '' : location.origin, shareToken)
    : null;
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast({ message: t('copied') });
    } catch {
      document.getElementById(ids.link)?.focus();
    }
  };
  const rotate = async () => {
    try {
      const s = await api.social.rotateShareToken(playlist.id);
      setShareToken(s.shareToken ?? null);
      refresh();
      toast({ message: t('linkReset') });
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    }
  };
  const remove = async () => {
    setSaving(true);
    try {
      await api.library.deletePlaylist(playlist.id);
      await qc.invalidateQueries({ queryKey: qk.playlists });
      toast({ message: tToast('playlistDeleted') });
      onClose();
      router.push('/library');
    } catch (err) {
      setError(toMessage(err));
      setSaving(false);
    }
  };

  if (confirmDelete)
    return (
      <Modal
        open={open}
        onClose={() => setConfirmDelete(false)}
        title={t('deleteConfirm', { title: playlist.title })}
        description={t('deleteConfirmHint')}
      >
        {error && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmDelete(false)} data-autofocus>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => void remove()}
            loading={saving}
            className="bg-danger-strong text-white shadow-none hover:brightness-95"
            data-testid="confirm-delete-playlist"
          >
            {t('deleteAction')}
          </Button>
        </div>
      </Modal>
    );

  return (
    <>
      <Modal open={open && !file} onClose={onClose} title={t('title')} className="sm:max-w-xl">
        <form
          onSubmit={save}
          className="mt-6 space-y-5"
          noValidate
          data-testid="playlist-edit-form"
        >
          <div className="flex flex-col gap-5 sm:flex-row">
            <div className="flex flex-col items-center gap-2 sm:w-40">
              <div className="relative size-40 overflow-hidden rounded-xl shadow-pop">
                {preview || coverUrl?.startsWith('data:') ? (
                  // eslint-disable-next-line @next/next/no-img-element -- brauzer ichidagi (blob:/data:) rasm
                  <img
                    src={preview ?? imageSrc(coverUrl, safeUrl) ?? ''}
                    alt=""
                    className="size-40 object-cover"
                  />
                ) : (
                  <CoverImage src={coverUrl} alt="" sizes="160px" className="size-40" />
                )}
              </div>
              <input
                ref={input}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <div className="flex w-full max-w-64 flex-col gap-1 sm:w-40">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => input.current?.click()}
                  loading={uploading}
                  className="h-auto min-h-9 w-full px-3 py-1.5 leading-tight"
                >
                  <Camera className="size-4 shrink-0" aria-hidden />
                  <span>{t('changeCover')}</span>
                </Button>
                {(preview || (coverUrl && playlist.coverUrl)) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeCover()}
                    className="h-auto min-h-9 w-full px-3 py-1.5 leading-tight text-fg-2"
                  >
                    <Trash2 className="size-4 shrink-0" aria-hidden />
                    <span>{t('removeCover')}</span>
                  </Button>
                )}
              </div>
              <p className="text-center text-xs text-fg-3">{t('coverHint', { mb: MB })}</p>
            </div>
            <div className="min-w-0 flex-1 space-y-4">
              <div>
                <label htmlFor={ids.title} className="mb-1.5 block text-sm font-medium text-fg-2">
                  {t('name')}
                </label>
                <input
                  id={ids.title}
                  data-autofocus
                  value={title}
                  maxLength={200}
                  onChange={(e) => setTitle(e.target.value)}
                  className={cn(fieldClass, 'h-12')}
                />
              </div>
              <div>
                <label htmlFor={ids.desc} className="mb-1.5 block text-sm font-medium text-fg-2">
                  {t('description')}
                </label>
                <textarea
                  id={ids.desc}
                  rows={4}
                  maxLength={1000}
                  value={description}
                  placeholder={t('descriptionPlaceholder')}
                  onChange={(e) => setDescription(e.target.value)}
                  className={cn(fieldClass, 'py-3')}
                />
              </div>
            </div>
          </div>
          <fieldset>
            <legend id={ids.vis} className="mb-2 text-sm font-medium text-fg-2">
              {t('visibility')}
            </legend>
            <div role="radiogroup" aria-labelledby={ids.vis} className="grid gap-2 sm:grid-cols-3">
              {VISIBILITIES.map((v) => (
                <label
                  key={v}
                  className={cn(
                    'flex cursor-pointer flex-col rounded-xl border px-3 py-2.5 transition-colors',
                    visibility === v
                      ? 'border-accent bg-accent/10'
                      : 'border-white/10 hover:border-white/25',
                  )}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <input
                      type="radio"
                      name="visibility"
                      value={v}
                      checked={visibility === v}
                      onChange={() => setVisibility(v)}
                      className="size-4 accent-[var(--color-accent,#facc15)]"
                    />
                    {t(`vis.${v}`)}
                  </span>
                  <span className="mt-1 text-xs text-fg-3">{t(`visHint.${v}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {link && visibility !== 'public' && (
            <div className="rounded-xl border border-white/10 p-3">
              <label htmlFor={ids.link} className="block text-sm font-medium">
                {t('shareLink')}
              </label>
              <p className="mb-2 text-xs text-fg-3">{t('shareLinkHint')}</p>
              <input
                id={ids.link}
                readOnly
                value={link}
                onFocus={(e) => e.target.select()}
                className={cn(fieldClass, 'mb-2 h-10 text-sm')}
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void copy()}>
                  <Copy className="size-4" aria-hidden />
                  {t('copyLink')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void rotate()}
                  title={t('resetLink')}
                >
                  <RefreshCw className="size-4" aria-hidden />
                  {t('resetLink')}
                </Button>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-4">
            <Button
              variant="ghost"
              onClick={() => setConfirmDelete(true)}
              className="text-danger hover:bg-danger/10 hover:text-danger"
              data-testid="delete-playlist"
            >
              <Trash2 className="size-4" aria-hidden />
              {t('delete')}
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose}>
                {t('cancel')}
              </Button>
              <Button type="submit" loading={saving} disabled={!title.trim()}>
                {t('save')}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
      <ImageCropDialog
        file={file}
        busy={uploading}
        onCancel={() => setFile(null)}
        onApply={(b) => void uploadCover(b)}
      />
    </>
  );
}
