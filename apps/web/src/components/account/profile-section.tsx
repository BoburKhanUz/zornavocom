'use client';

import { Camera, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/auth/auth-form';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { ImageCropDialog } from './image-crop-dialog';
import { safeUrl } from '@/lib/utils/safe-url';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, imageSrc, validateImage } from './image-crop';

const MB = IMAGE_MAX_BYTES / 1024 / 1024;

export function Avatar({
  name,
  url: raw,
  size = 96,
}: {
  name: string;
  url: string | null;
  size?: number;
}) {
  const url = imageSrc(raw, safeUrl);
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- foydalanuvchi rasmi (CDN/imzolangan URL)
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-deep font-extrabold text-on-accent"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {(name.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
}

/** Sozlamalar → Profil: ism va avatar (kesish, 512 px, `/media/uploads` + `PUT /me/avatar`). */
export function ProfileSection() {
  const t = useTranslations('account.profile');
  const toMessage = useErrorMessage();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const [name, setName] = useState(user?.displayName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), hint: useId(), title: useId() };

  useEffect(() => setName(user?.displayName ?? ''), [user?.displayName]);
  if (!user) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const v = name.trim();
    if (!v) return setError(t('nameRequired'));
    setError(null);
    setSaving(true);
    try {
      setUser(await api.updateMe({ displayName: v }));
      toast({ message: t('saved') });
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
        message: bad === 'type' ? t('avatarBadType') : t('avatarTooBig', { mb: MB }),
        tone: 'error',
      });
    setFile(f);
  };

  const upload = async (blob: Blob) => {
    setUploading(true);
    try {
      const assetId = await api.uploadImage(blob, 'avatar', 'avatar.jpg');
      setUser(await api.setAvatar(assetId));
      toast({ message: t('avatarSaved') });
      setFile(null);
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    try {
      setUser(await api.setAvatar(null));
      toast({ message: t('avatarRemoved') });
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    }
  };

  return (
    <section
      aria-labelledby={ids.title}
      className="rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
      data-testid="profile-section"
    >
      <h2 id={ids.title} className="mb-4 text-lg font-bold">
        {t('title')}
      </h2>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-3">
          <Avatar name={user.displayName} url={user.avatarUrl} />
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
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
              <Camera className="size-4" aria-hidden />
              {t('changeAvatar')}
            </Button>
            {user.avatarUrl && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void removeAvatar()}
                aria-label={t('removeAvatar')}
                title={t('removeAvatar')}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            )}
          </div>
          <p className="max-w-[12rem] text-center text-xs text-fg-3">
            {t('avatarHint', { mb: MB })}
          </p>
        </div>
        <form onSubmit={save} className="min-w-0 flex-1 space-y-3" noValidate>
          <label htmlFor={ids.name} className="block text-sm font-medium text-fg-2">
            {t('displayName')}
          </label>
          <input
            id={ids.name}
            value={name}
            maxLength={80}
            autoComplete="nickname"
            aria-describedby={ids.hint}
            aria-invalid={Boolean(error)}
            onChange={(e) => setName(e.target.value)}
            className="h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-base outline-none focus:border-accent"
          />
          <p id={ids.hint} className="text-xs text-fg-3">
            {t('displayNameHint')}
          </p>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button
            type="submit"
            loading={saving}
            disabled={!name.trim() || name.trim() === user.displayName}
          >
            {t('save')}
          </Button>
        </form>
      </div>
      <ImageCropDialog
        file={file}
        round
        busy={uploading}
        onCancel={() => setFile(null)}
        onApply={(b) => void upload(b)}
      />
    </section>
  );
}
