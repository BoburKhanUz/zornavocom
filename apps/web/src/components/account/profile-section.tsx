'use client';

import { Camera } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/auth/error-message';
import { Section } from '@/components/settings/controls';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { ImageCropDialog } from './image-crop-dialog';
import { Avatar } from './avatar';
import { waitForImage } from './wait-for-image';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, validateImage } from './image-crop';

const MB = IMAGE_MAX_BYTES / 1024 / 1024;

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
  const [preview, setPreview] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), hint: useId() };

  useEffect(() => setName(user?.displayName ?? ''), [user?.displayName]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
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
      const saved = await api.setAvatar(assetId);
      setUser(saved);
      setPreview(URL.createObjectURL(blob));
      setFile(null);
      toast({ message: t('avatarSaved') });
      if (!saved.avatarUrl) void showWhenReady();
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  // Server rasmni tekshirib, tozalab beradi (bir necha soniya): tayyor havola kelgach hamma joyda yangilanadi.
  const showWhenReady = async () => {
    const me = await waitForImage(
      () => api.me(),
      (u) => u.avatarUrl,
    );
    // Kutish davomida hisobdan chiqilgan yoki almashgan bo'lsa tegilmaydi.
    if (useAuth.getState().user?.id !== user.id) return;
    if (me) setUser(me);
    else toast({ message: t('avatarProcessing') });
  };

  const removeAvatar = async () => {
    try {
      setPreview(null);
      setUser(await api.setAvatar(null));
      toast({ message: t('avatarRemoved') });
    } catch (err) {
      toast({ message: toMessage(err), tone: 'error' });
    }
  };

  const changed = Boolean(name.trim()) && name.trim() !== user.displayName;

  return (
    <Section label={t('title')} testId="profile-section">
      <div className="flex items-center gap-4 py-5 sm:gap-5">
        <Avatar name={user.displayName} url={user.avatarUrl} size={80} preview={preview} />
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
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-x-1 gap-y-2">
            <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
              <Camera className="size-4" aria-hidden />
              {t('changeAvatar')}
            </Button>
            {(user.avatarUrl || preview) && (
              <Button size="sm" variant="ghost" onClick={() => void removeAvatar()}>
                {t('removeAvatar')}
              </Button>
            )}
          </div>
          <p className="mt-2 text-xs text-fg-3">{t('avatarHint', { mb: MB })}</p>
        </div>
      </div>
      <form onSubmit={save} className="py-5" noValidate>
        <label htmlFor={ids.name} className="font-medium">
          {t('displayName')}
        </label>
        <p id={ids.hint} className="mt-0.5 text-sm text-fg-2">
          {t('displayNameHint')}
        </p>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            id={ids.name}
            value={name}
            maxLength={80}
            autoComplete="nickname"
            aria-describedby={ids.hint}
            aria-invalid={Boolean(error)}
            onChange={(e) => setName(e.target.value)}
            className="h-11 w-full min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-base outline-none focus:border-accent"
          />
          {(changed || saving) && (
            <Button type="submit" loading={saving}>
              {t('save')}
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
      </form>
      <ImageCropDialog
        file={file}
        round
        busy={uploading}
        onCancel={() => setFile(null)}
        onApply={(b) => void upload(b)}
      />
    </Section>
  );
}
