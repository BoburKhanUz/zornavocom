'use client';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Camera, Instagram, Lock, Send, Youtube, Globe, Music2 } from 'lucide-react';
import {
  Avatar,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Field,
  FileDrop,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  formatNumber,
  readImageSize,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { studioUpload } from '@/lib/upload';
import { useSession } from '@/components/session';

interface Picked {
  file: File;
  url: string;
}

export default function ProfilePage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.profile() });
  // Oylik tinglovchilar — oxirgi 28 kun statistikasi (boshqaruv paneli bilan bir xil kesh kaliti).
  const stats = useQuery({
    queryKey: ['stats', 'artist', '28d', 'all'],
    queryFn: () => api.stats('artist', '28d'),
  });
  const editable = can('profile.edit');
  const url = z
    .string()
    .trim()
    .url(t('validation.url'))
    .startsWith('https://', t('validation.url'))
    .or(z.literal(''));
  const schema = z.object({
    stageName: z
      .string()
      .trim()
      .min(1, t('validation.required'))
      .max(80, t('validation.max', { max: 80 })),
    bio: z.string().max(3000, t('validation.max', { max: 3000 })),
    instagram: url,
    telegram: url,
    youtube: url,
    tiktok: url,
    website: url,
  });
  type Form = z.infer<typeof schema>;
  const form = useForm<Form>({ resolver: zodResolver(schema), mode: 'onBlur' });
  const [avatarPick, setAvatar] = useState<Picked | null>(null);
  const [bannerPick, setBanner] = useState<Picked | null>(null);
  const avatar = avatarPick?.url ?? q.data?.avatarUrl ?? null;
  const banner = bannerPick?.url ?? q.data?.bannerUrl ?? null;
  useEffect(() => {
    if (q.data)
      form.reset({
        stageName: q.data.stageName,
        bio: q.data.bio,
        ...{ instagram: '', telegram: '', youtube: '', tiktok: '', website: '' },
        ...q.data.socials,
      } as Form);
  }, [q.data, form]);
  const m = useMutation({
    mutationFn: async (v: Form) => {
      const [av, bn] = await Promise.all([
        avatarPick && studioUpload({ file: avatarPick.file, kind: 'avatar' }),
        bannerPick && studioUpload({ file: bannerPick.file, kind: 'banner' }),
      ]);
      return api.updateProfile({
        ...(av ? { avatarUploadId: av.uploadId } : {}),
        ...(bn ? { bannerUploadId: bn.uploadId } : {}),
        stageName: v.stageName,
        bio: v.bio,
        socials: {
          instagram: v.instagram,
          telegram: v.telegram,
          youtube: v.youtube,
          tiktok: v.tiktok,
          website: v.website,
        },
      });
    },
    onSuccess: (p) => {
      qc.setQueryData(['profile'], p);
      form.reset(form.getValues());
      setAvatar(null);
      setBanner(null);
      toast.success(t(p.pendingChanges ? 'profile.sentForReview' : 'profile.saved'));
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const bio = form.watch('bio') ?? '';
  const stageName = form.watch('stageName') ?? '';
  const pick = (set: (v: Picked) => void) => async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    await readImageSize(f).catch(() => null);
    set({ file: f, url: URL.createObjectURL(f) });
  };
  const socials = [
    ['instagram', Instagram, 'https://instagram.com/…'],
    ['telegram', Send, 'https://t.me/…'],
    ['youtube', Youtube, 'https://youtube.com/@…'],
    ['tiktok', Music2, 'https://tiktok.com/@…'],
    ['website', Globe, 'https://…'],
  ] as const;

  return (
    <form onSubmit={form.handleSubmit((v) => m.mutate(v))} noValidate>
      <PageHeader
        title={t('profile.title')}
        description={t('profile.subtitle')}
        actions={
          editable && (
            <Button
              type="submit"
              loading={m.isPending}
              disabled={!form.formState.isDirty && !avatarPick && !bannerPick}
            >
              {t('common.save')}
            </Button>
          )
        }
      />
      {!editable && (
        <Callout tone="info" icon={<Lock />} className="mb-4">
          {t('profile.noPermission')}
        </Callout>
      )}
      {q.data?.pendingChanges && (
        <Callout tone="info" className="mb-4">
          {t('profile.pendingReview')}
        </Callout>
      )}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardBody className="grid grid-cols-1 gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
              <div className="flex flex-col items-center gap-2">
                <div className="relative">
                  {avatar ? (
                    <img src={avatar} alt="" className="size-28 rounded-full object-cover" />
                  ) : (
                    <Avatar name={stageName || '?'} size={112} />
                  )}
                  <span className="absolute bottom-1 right-1 flex size-8 items-center justify-center rounded-full border-2 border-bg-raised bg-accent text-accent-fg">
                    <Camera className="size-4" />
                  </span>
                </div>
                <span className="text-xs text-fg-subtle">{t('profile.avatarHint')}</span>
              </div>
              <div className="flex flex-col gap-3">
                <FileDrop
                  kind="avatar"
                  compact
                  onFiles={pick(setAvatar)}
                  title={t('profile.avatar')}
                  disabled={!editable}
                />
                <FileDrop
                  kind="banner"
                  compact
                  onFiles={pick(setBanner)}
                  title={`${t('profile.banner')} · ${t('profile.bannerHint')}`}
                  disabled={!editable}
                />
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardBody className="flex flex-col gap-5">
              {q.isLoading ? (
                <>
                  <Skeleton className="h-10" />
                  <Skeleton className="h-40" />
                </>
              ) : (
                <>
                  <Field
                    label={t('profile.stageName')}
                    error={form.formState.errors.stageName?.message}
                  >
                    <Input {...form.register('stageName')} disabled={!editable} />
                  </Field>
                  <Field
                    label={t('profile.bio')}
                    hint={t('profile.bioHint', { count: bio.length })}
                    error={form.formState.errors.bio?.message}
                  >
                    <Textarea {...form.register('bio')} rows={7} disabled={!editable} />
                  </Field>
                </>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('profile.socials')} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              {socials.map(([key, Icon, ph]) => (
                <Field
                  key={key}
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <Icon className="size-4 text-fg-subtle" /> {t(`onboarding.${key}`)}
                    </span>
                  }
                  error={form.formState.errors[key]?.message}
                >
                  <Input
                    {...form.register(key)}
                    placeholder={ph}
                    inputMode="url"
                    disabled={!editable}
                  />
                </Field>
              ))}
            </CardBody>
          </Card>
        </div>
        <aside>
          <Card className="sticky top-24 overflow-hidden">
            <div className="relative h-32 bg-gradient-to-br from-amber-500/40 via-orange-700/30 to-bg-overlay">
              {banner && (
                <img src={banner} alt="" className="absolute inset-0 size-full object-cover" />
              )}
            </div>
            <CardBody className="-mt-12">
              {avatar ? (
                <img
                  src={avatar}
                  alt=""
                  className="size-24 rounded-full border-4 border-bg-raised object-cover"
                />
              ) : (
                <Avatar name={stageName || '?'} size={96} className="border-4 border-bg-raised" />
              )}
              <p className="mt-3 flex items-center gap-1.5 text-xl font-bold text-fg">
                <span className="truncate">{stageName || '—'}</span>
                {q.data?.verified && (
                  <BadgeCheck
                    className="size-5 shrink-0 text-accent"
                    aria-label={t('profile.verified')}
                  />
                )}
              </p>
              {stats.data && (
                <p className="text-sm text-fg-subtle">
                  {formatNumber(stats.data.totals.listeners.value, locale)}{' '}
                  {t('profile.monthlyListeners')}
                </p>
              )}
              <p className="mt-3 line-clamp-5 whitespace-pre-line text-sm text-fg-muted">{bio}</p>
              <p className="mt-4 text-xs uppercase tracking-wide text-fg-subtle">
                {t('profile.preview')}
              </p>
            </CardBody>
          </Card>
        </aside>
      </div>
      {editable && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 p-3 backdrop-blur sm:hidden">
          <Button type="submit" size="lg" className="w-full" loading={m.isPending}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </form>
  );
}
