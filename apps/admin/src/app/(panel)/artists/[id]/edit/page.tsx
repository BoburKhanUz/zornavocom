'use client';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, ImageIcon, Link2, Loader2, Unlink } from 'lucide-react';
import type { AdminArtistDetail } from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  ErrorState,
  Field,
  FileDrop,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  UploadRow,
  cn,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { artistPatch, formFromArtist, socialOk, SOCIAL_KEYS } from '@/lib/api-ext/artist-edit';
import { saveWhenCoverReady } from '@/lib/api-ext/catalog-edit';
import { errorText } from '@/lib/api-ext/error-text';
import { releaseUploadApi } from '@/lib/api-ext/release-upload';
import { ArtistAccountDialog } from '@/components/artist-account';
import { ArtistUnlinkDialog } from '@/components/artist-unlink';
import {
  FilePreview,
  FormError,
  ReleaseLayout,
  useCoverUpload,
  useUnsavedGuard,
} from '@/components/release-form';
import { useSession } from '@/components/session';

const SOCIAL_LABEL = {
  instagram: 'Instagram',
  telegram: 'Telegram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
} as const;

export default function EditArtistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useT();
  const q = useQuery({
    queryKey: ['admin-artist', id],
    queryFn: () => releaseUploadApi().artist(id),
    // Yozayotgan paytda fon yangilanishi formani almashtirmasin
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (q.isError)
    return (
      <ErrorState
        title={t('xArtist.notFound')}
        description={errorText(q.error, t)}
        onRetry={() => void q.refetch()}
      />
    );
  if (!q.data)
    return (
      <>
        <PageHeader title={t('xArtist.editTitle')} />
        <ReleaseLayout
          main={
            <>
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-80 rounded-xl" />
              <Skeleton className="h-56 rounded-xl" />
            </>
          }
          side={<Skeleton className="h-96 rounded-xl" />}
        />
      </>
    );
  return <EditArtist key={q.data.id} artist={q.data} />;
}

function EditArtist({ artist }: { artist: AdminArtistDetail }) {
  const { t } = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const [was] = useState(() => formFromArtist(artist));
  const [form, setForm] = useState(was);
  const avatar = useCoverUpload('avatar');
  const banner = useCoverUpload('banner');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const images = [avatar.cover, banner.cover];
  const patch = artistPatch(was, form, {
    avatarUploadId: avatar.cover?.uploadId,
    bannerUploadId: banner.cover?.uploadId,
  });
  const imageBusy = images.some((x) => x && x.status !== 'done');
  const dirty = Object.keys(patch).length > 0 || images.some(Boolean);
  useUnsavedGuard(dirty);
  const badUrl = (k: (typeof SOCIAL_KEYS)[number]) =>
    socialOk(form.socials[k]) ? undefined : t('xArtist.urlError');
  const invalid = !form.name.trim() || SOCIAL_KEYS.some((k) => !!badUrl(k));

  const back = () => router.push('/artists?tab=artists');
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveWhenCoverReady(() => releaseUploadApi().updateArtist(artist.id, patch), {
        onWait: () => setWaiting(true),
      });
      await qc.invalidateQueries({ queryKey: ['res', 'catalogArtists'] });
      toast.success(t('xUpload.edit.saved'));
      back();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
      setWaiting(false);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb={
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 hover:text-fg"
            onClick={() => (dirty ? setLeaving(true) : back())}
          >
            <ArrowLeft className="size-4" /> {t('xArtist.back')}
          </button>
        }
        title={t('xArtist.editTitle')}
        description={t('xArtist.editSubtitle')}
      />
      <ReleaseLayout
        main={
          <>
            <AccountCard artist={artist} />
            <Card>
              <CardHeader title={t('xArtist.main')} />
              <CardBody className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={t('xArtist.name')}
                  error={form.name.trim() ? undefined : t('xArtist.nameError')}
                >
                  <Input
                    value={form.name}
                    maxLength={200}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </Field>
                <Field label={t('xArtist.city')} optionalLabel={t('xUpload.optional')}>
                  <Input
                    value={form.city}
                    maxLength={100}
                    onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                  />
                </Field>
                <Field
                  className="sm:col-span-2"
                  label={t('xArtist.bio')}
                  optionalLabel={t('xUpload.optional')}
                >
                  <Textarea
                    rows={7}
                    value={form.bio}
                    maxLength={3000}
                    onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                  />
                </Field>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t('xArtist.socials')} />
              <CardBody className="grid gap-4 sm:grid-cols-2">
                {SOCIAL_KEYS.map((k) => (
                  <Field
                    key={k}
                    label={k === 'website' ? t('xArtist.website') : SOCIAL_LABEL[k]}
                    optionalLabel={t('xUpload.optional')}
                    error={badUrl(k)}
                  >
                    <Input
                      type="url"
                      inputMode="url"
                      placeholder="https://"
                      value={form.socials[k]}
                      maxLength={300}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          socials: { ...f.socials, [k]: e.target.value },
                        }))
                      }
                    />
                  </Field>
                ))}
              </CardBody>
            </Card>
          </>
        }
        side={
          <>
            <ImageCard
              kind="avatar"
              state={avatar}
              currentUrl={artist.avatarUrl}
              name={form.name || artist.name}
              disabled={busy}
            />
            <ImageCard
              kind="banner"
              state={banner}
              currentUrl={artist.bannerUrl}
              name={form.name || artist.name}
              disabled={busy}
            />
          </>
        }
      />
      <div className="sticky bottom-0 z-20 -mx-4 -mb-6 mt-6 border-t border-line bg-bg px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6 lg:-mx-8 lg:-mb-8 lg:px-8">
        {error && (
          <Callout tone="danger" className="mb-3">
            {error}
          </Callout>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-fg-muted" aria-live="polite">
            {waiting
              ? t('xArtist.imageWait')
              : images.some((x) => x?.status === 'uploading')
                ? t('xUpload.uploading')
                : invalid
                  ? t('xUpload.fix')
                  : t(dirty ? 'xUpload.edit.dirty' : 'xUpload.edit.clean')}
          </p>
          <div className="flex gap-2">
            <Button
              className="flex-1 sm:flex-none"
              variant="secondary"
              disabled={busy}
              onClick={() => (dirty ? setLeaving(true) : back())}
            >
              {t('common.cancel')}
            </Button>
            <Button
              className="flex-1 sm:flex-none"
              disabled={busy || !dirty || invalid || imageBusy}
              onClick={() => void save()}
            >
              {busy && <Loader2 className="animate-spin" />} {t('common.save')}
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t('xUpload.edit.leave')}
        description={t('xUpload.edit.leaveHint')}
        confirmLabel={t('xUpload.edit.leaveYes')}
        cancelLabel={t('xUpload.edit.stay')}
        onConfirm={back}
      />
    </>
  );
}

/** Sahifa kimning hisobida: biriktirilmagan bo'lsa shu yerdan biriktiriladi (yozilgan o'zgarishlar yo'qolmaydi). */
function AccountCard({ artist }: { artist: AdminArtistDetail }) {
  const { t, locale } = useT();
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const [unlink, setUnlink] = useState(false);
  const a = artist.account;
  return (
    <Card>
      <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Avatar name={artist.name} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 font-semibold text-fg">
              <span className="truncate">{artist.name}</span>
              {artist.verified && (
                <BadgeCheck
                  className="size-4 shrink-0 text-accent"
                  aria-label={t('catalog.verified')}
                />
              )}
              {artist.ai && <Badge className="px-1 py-0 text-[10px]">AI</Badge>}
            </p>
            <p className="text-sm text-fg-muted">
              {a
                ? `${a.name} · ${a.phone} · ${t('xArtist.since', { date: formatDate(a.since, locale) })}`
                : t('xArtist.none')}
            </p>
          </div>
        </div>
        {a ? (
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <Badge tone="success">{t('xArtist.linked')}</Badge>
            {can('partners.manage') && (
              <Button variant="secondary" onClick={() => setUnlink(true)}>
                <Unlink /> {t('xArtist.unlink')}
              </Button>
            )}
          </div>
        ) : (
          can('partners.manage') && (
            <Button className="max-sm:w-full" onClick={() => setOpen(true)}>
              <Link2 /> {t('xArtist.link')}
            </Button>
          )
        )}
      </CardBody>
      {!a && <p className="px-5 pb-5 text-sm text-fg-subtle">{t('xArtist.noneHint')}</p>}
      <ArtistAccountDialog artist={open ? artist : null} onClose={() => setOpen(false)} />
      {a && unlink && (
        <ArtistUnlinkDialog artist={artist} account={a} onClose={() => setUnlink(false)} />
      )}
    </Card>
  );
}

function ImageCard({
  kind,
  state,
  currentUrl,
  name,
  disabled,
}: {
  kind: 'avatar' | 'banner';
  state: ReturnType<typeof useCoverUpload>;
  currentUrl: string | null;
  name: string;
  disabled?: boolean;
}) {
  const { t } = useT();
  const { cover, upload, reset } = state;
  const label = t(`xArtist.${kind}`);
  const box = cn(
    'border border-line object-cover',
    kind === 'avatar'
      ? 'mx-auto aspect-square w-full max-w-40 rounded-full'
      : 'aspect-[7/3] w-full rounded-xl',
  );
  return (
    <Card>
      <CardHeader title={label} description={t(`xArtist.${kind}Hint`)} />
      <CardBody className="flex flex-col gap-3">
        {cover ? (
          <FilePreview
            file={cover.file}
            label={label}
            className={box}
            width={kind === 'avatar' ? 400 : 700}
            height={kind === 'avatar' ? 400 : 300}
          />
        ) : currentUrl ? (
          <img src={currentUrl} alt={`${label}: ${name}`} className={box} />
        ) : null}
        {cover && (
          <UploadRow
            icon={<ImageIcon className="size-4" />}
            name={cover.file.name}
            size={cover.file.size}
            status={cover.status}
            progress={cover.progress}
            onRetry={() => void upload(cover.file)}
            onRemove={disabled ? undefined : reset}
          />
        )}
        <FileDrop
          kind={kind}
          compact
          disabled={disabled}
          title={cover || currentUrl ? t('xArtist.imageChange') : undefined}
          onFiles={([f]) => f && void upload(f)}
        />
        <FormError>{state.error}</FormError>
      </CardBody>
    </Card>
  );
}
