'use client';
import { useState } from 'react';
import { ExternalLink, ImagePlus, Plus } from 'lucide-react';
import { LOCALES, type HomeBanner, type Locale } from '@zornavo/shared';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DateInput,
  Field,
  Input,
  LOCALE_LABELS,
  PageHeader,
  Progress,
  Switch,
  formatDate,
  toast,
  todayIn,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useInvalidate, useUpdateRow } from '@/lib/hooks';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { ResourceTable } from '@/components/resource-table';
import { BANNER_TARGET, bannerImageError, bannerTarget } from '@/lib/banner-form';

type BannerRow = HomeBanner & { imageUrl?: string | null; imageAssetId?: string | null };
const today = () => todayIn();

export default function BannersPage() {
  const { t, locale } = useT();
  const upd = useUpdateRow('banners');
  const invalidate = useInvalidate();
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  // Mock rejimda (rasm URL'i bo'lmaydi) yuklangan faylni darhol ko'rsatish uchun lokal oldindan ko'rish.
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const setImage = async (b: BannerRow, file: File) => {
    const err = bannerImageError(file);
    if (err) return toast.error(t(`xGaps.banners.${err}`));
    setUploading(b.id);
    try {
      const imageAssetId = await gapsApi().uploadMedia('banner', file);
      await getApi().update('banners', b.id, { imageAssetId } as Partial<HomeBanner>);
      setPreviews((p) => ({ ...p, [b.id]: URL.createObjectURL(file) }));
      toast.success(t('banners.saved'));
      await invalidate('banners');
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setUploading(null);
    }
  };
  return (
    <>
      <PageHeader
        title={t('banners.title')}
        description={t('banners.subtitle')}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> {t('xGaps.banners.add')}
          </Button>
        }
      />
      <ResourceTable
        resource="banners"
        label={t('banners.title')}
        searchText={(b) => Object.values(b.title).join(' ')}
        columns={[
          {
            id: 'title',
            header: t('cols.title'),
            primary: true,
            cell: (b) => {
              const row = b as BannerRow;
              const src = previews[b.id] ?? row.imageUrl ?? null;
              return (
                <div className="flex items-center gap-3">
                  <label
                    className="group relative h-10 w-20 shrink-0 cursor-pointer overflow-hidden rounded-md bg-gradient-to-r from-amber-500/50 to-orange-600/30"
                    aria-label={`${t('xGaps.banners.image')}: ${b.title[locale]}`}
                  >
                    {src ? (
                      <img src={src} alt="" className="size-full object-cover" />
                    ) : (
                      <span className="flex size-full items-center justify-center text-white/70">
                        <ImagePlus className="size-4" />
                      </span>
                    )}
                    <span className="absolute inset-0 hidden items-center justify-center bg-black/60 text-[10px] font-medium text-white group-hover:flex">
                      {uploading === b.id ? '…' : t('xGaps.banners.change')}
                    </span>
                    <input
                      type="file"
                      className="sr-only"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploading !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void setImage(row, f);
                      }}
                    />
                  </label>
                  <span className="flex flex-col">
                    <span className="font-medium text-fg">{b.title[locale]}</span>
                    {!src && (
                      <span className="text-xs text-amber-300">{t('xGaps.banners.noImage')}</span>
                    )}
                  </span>
                </div>
              );
            },
          },
          {
            id: 'link',
            header: t('banners.link'),
            cell: (b) => (
              <span className="inline-flex items-center gap-1 font-mono text-xs text-fg-muted">
                <ExternalLink className="size-3" /> {b.targetUrl}
              </span>
            ),
            hideOnMobile: true,
          },
          {
            id: 'locales',
            header: t('cols.locale'),
            cell: (b) => (
              <span className="flex flex-wrap gap-1">
                {LOCALES.map((l) => (
                  <Badge
                    key={l}
                    tone={b.locales.includes(l) ? 'info' : 'neutral'}
                    className={b.locales.includes(l) ? '' : 'opacity-40 line-through'}
                  >
                    {LOCALE_LABELS[l].short}
                  </Badge>
                ))}
              </span>
            ),
            hideOnMobile: true,
          },
          {
            id: 'when',
            header: t('cols.schedule'),
            sortValue: (b) => b.startsAt,
            cell: (b) =>
              `${formatDate(b.startsAt, locale, { day: 'numeric', month: 'short' })} – ${b.endsAt ? formatDate(b.endsAt, locale, { day: 'numeric', month: 'short' }) : '∞'}`,
          },
          {
            id: 'active',
            header: t('status.active'),
            cell: (b) => (
              <Switch
                checked={b.active}
                aria-label={`${b.title[locale]}: ${t('status.active')}`}
                onCheckedChange={(v) =>
                  upd(
                    b.id,
                    { active: v },
                    {
                      message: t('banners.saved'),
                      undoLabel: t('common.undo'),
                      before: { active: b.active },
                    },
                  )
                }
              />
            ),
          },
        ]}
      />
      <CreateBannerDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function CreateBannerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const empty = {
    title: { 'uz-Latn': '', 'uz-Cyrl': '', ru: '', en: '' } as Record<Locale, string>,
    targetUrl: '',
    startsAt: today(),
    endsAt: '',
    locales: ['uz-Latn'] as Locale[],
  };
  const [f, setF] = useState(empty);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const targetOk = BANNER_TARGET.test(f.targetUrl.trim());
  const titlesOk = f.locales.length > 0 && f.locales.every((l) => f.title[l].trim());
  const datesOk = !f.endsAt || f.endsAt > f.startsAt;
  const imgErr = file ? bannerImageError(file) : null;
  const valid = targetOk && titlesOk && datesOk && !imgErr;
  const close = () => {
    setF(empty);
    setFile(null);
    setProgress(null);
    onClose();
  };
  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      let imageAssetId: string | null = null;
      if (file) {
        setProgress(0);
        imageAssetId = await gapsApi().uploadMedia('banner', file, (p) => setProgress(p));
      }
      const title = Object.fromEntries(
        f.locales.map((l) => [l, f.title[l].trim()]),
      ) as HomeBanner['title'];
      await getApi().create('banners', {
        id: '',
        title,
        imageAssetId,
        targetUrl: f.targetUrl.trim(),
        ...(bannerTarget(f.targetUrl) ?? {}),
        startsAt: new Date(`${f.startsAt}T00:00:00Z`).toISOString(),
        endsAt: f.endsAt ? new Date(`${f.endsAt}T23:59:59Z`).toISOString() : null,
        locales: f.locales,
        active: true,
      } as unknown as HomeBanner);
      toast.success(t('common.created'));
      await invalidate('banners');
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
        title={t('xGaps.banners.add')}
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
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium text-fg">{t('cols.locale')}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {LOCALES.map((l) => (
                <label key={l} className="flex items-center gap-2 text-sm text-fg-muted">
                  <Checkbox
                    checked={f.locales.includes(l)}
                    aria-label={LOCALE_LABELS[l].name}
                    onCheckedChange={(v) =>
                      setF({
                        ...f,
                        locales: v === true ? [...f.locales, l] : f.locales.filter((x) => x !== l),
                      })
                    }
                  />{' '}
                  {LOCALE_LABELS[l].name}
                </label>
              ))}
            </div>
          </fieldset>
          {f.locales.map((l) => (
            <Field key={l} label={`${t('cols.title')} (${LOCALE_LABELS[l].short})`}>
              <Input
                value={f.title[l]}
                maxLength={120}
                onChange={(e) => setF({ ...f, title: { ...f.title, [l]: e.target.value } })}
              />
            </Field>
          ))}
          <Field
            label={t('banners.link')}
            hint={t('xGaps.banners.targetHint')}
            error={f.targetUrl && !targetOk ? t('xGaps.banners.targetInvalid') : undefined}
          >
            <Input
              value={f.targetUrl}
              placeholder="zornavo://playlist/…"
              onChange={(e) => setF({ ...f, targetUrl: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('xGaps.banners.startsAt')}>
              <DateInput value={f.startsAt} onChange={(v) => setF({ ...f, startsAt: v })} />
            </Field>
            <Field
              label={t('xGaps.banners.endsAt')}
              optionalLabel={t('common.optional')}
              error={!datesOk ? t('xGaps.banners.datesInvalid') : undefined}
            >
              <DateInput
                value={f.endsAt}
                min={f.startsAt || undefined}
                onChange={(v) => setF({ ...f, endsAt: v })}
              />
            </Field>
          </div>
          <Field
            label={t('xGaps.banners.image')}
            hint={t('xGaps.banners.imageHint')}
            error={imgErr ? t(`xGaps.banners.${imgErr}`) : undefined}
          >
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-sm text-fg-muted hover:border-accent/50">
              <ImagePlus className="size-4" />{' '}
              <span className="truncate">{file?.name ?? t('xGaps.common.chooseFile')}</span>
              <input
                type="file"
                className="sr-only"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </Field>
          {progress !== null && <Progress value={progress} label={t('xGaps.common.uploading')} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
