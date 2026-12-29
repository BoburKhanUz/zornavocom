'use client';
import { useState } from 'react';
import { ExternalLink, ImagePlus, Plus } from 'lucide-react';
import { LOCALES, type HomeBanner } from '@zornavo/shared';
import {
  Badge,
  Button,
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
import { getApi, isMockMode } from '@/lib/api';
import { useInvalidate, useUpdateRow } from '@/lib/hooks';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { ResourceTable } from '@/components/resource-table';
import { EditButton, FormDialog, LocalizedTitles } from '@/components/edit-form';
import { bannerImageError } from '@/lib/banner-form';
import {
  bannerForm,
  bannerLinkOk,
  bannerPayload,
  changedFields,
  isEmptyPatch,
  titlesReady,
} from '@/lib/edit-forms';

type BannerRow = HomeBanner & { imageUrl?: string | null; imageAssetId?: string | null };

export default function BannersPage() {
  const { t, locale } = useT();
  const upd = useUpdateRow('banners');
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState<BannerRow | 'new' | null>(null);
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
          <Button onClick={() => setEditing('new')}>
            <Plus /> {t('xGaps.banners.add')}
          </Button>
        }
      />
      <ResourceTable
        resource="banners"
        label={t('banners.title')}
        searchText={(b) => Object.values(b.title).join(' ')}
        rowActions={(b) => <EditButton name={b.title[locale]} onClick={() => setEditing(b)} />}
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
              <span
                className="flex max-w-56 items-center gap-1 font-mono text-xs text-fg-muted"
                title={b.targetUrl}
              >
                <ExternalLink className="size-3 shrink-0" />
                <span className="truncate">{b.targetUrl}</span>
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
      {editing && (
        <BannerDialog
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function BannerDialog({ row, onClose }: { row: BannerRow | null; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [initial] = useState(() => bannerForm(row, todayIn()));
  const [f, setF] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const targetOk = bannerLinkOk(f.targetUrl, row?.targetUrl);
  const datesOk = !f.endsAt || f.endsAt >= f.startsAt;
  const imgErr = file ? bannerImageError(file) : null;
  const valid = targetOk && titlesReady(f.title, f.locales) && !!f.startsAt && datesOk && !imgErr;
  const save = async () => {
    let imageAssetId: string | null | undefined;
    if (file) {
      setProgress(0);
      try {
        imageAssetId = await gapsApi().uploadMedia('banner', file, (p) => setProgress(p));
      } finally {
        setProgress(null);
      }
    }
    if (row) {
      const patch = {
        ...changedFields(bannerPayload(initial), bannerPayload(f)),
        ...(imageAssetId ? { imageAssetId } : {}),
      };
      if (isEmptyPatch(patch)) return;
      await getApi().update('banners', row.id, patch as Partial<HomeBanner>);
      toast.success(t('banners.saved'));
    } else {
      await getApi().create('banners', {
        ...(isMockMode() ? { id: `bn_${Date.now()}` } : { id: '' }),
        ...bannerPayload(f),
        imageAssetId: imageAssetId ?? null,
        active: true,
      } as unknown as HomeBanner);
      toast.success(t('common.created'));
    }
    await invalidate('banners');
  };
  return (
    <FormDialog
      title={row ? t('xEdit.banners.edit') : t('xGaps.banners.add')}
      isNew={!row}
      valid={valid}
      onSave={save}
      onClose={onClose}
    >
      <LocalizedTitles
        label={t('cols.title')}
        title={f.title}
        locales={f.locales}
        onTitle={(title) => setF({ ...f, title })}
        onLocales={(locales) => setF({ ...f, locales })}
      />
      <Field
        label={t('banners.link')}
        hint={t('xEdit.banners.linkHint')}
        error={f.targetUrl && !targetOk ? t('xGaps.banners.targetInvalid') : undefined}
      >
        <Input
          value={f.targetUrl}
          placeholder="zornavo://playlist/…"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => setF({ ...f, targetUrl: e.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('xGaps.banners.startsAt')}>
          <DateInput value={f.startsAt} onChange={(v) => setF({ ...f, startsAt: v })} />
        </Field>
        <Field
          label={t('xGaps.banners.endsAt')}
          optionalLabel={t('common.optional')}
          error={!datesOk ? t('xEdit.datesInvalid') : undefined}
        >
          <DateInput
            value={f.endsAt}
            min={f.startsAt || undefined}
            onChange={(v) => setF({ ...f, endsAt: v })}
          />
        </Field>
      </div>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium text-fg">{t('xGaps.banners.image')}</span>
        {row?.imageUrl && !file && (
          <img src={row.imageUrl} alt="" className="h-20 w-full rounded-lg object-cover" />
        )}
        <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-sm text-fg-muted focus-within:border-accent hover:border-accent/50">
          <ImagePlus className="size-4 shrink-0" />
          <span className="truncate">
            {file?.name ?? t(row ? 'xEdit.banners.changeImage' : 'xGaps.common.chooseFile')}
          </span>
          <input
            type="file"
            className="sr-only"
            aria-label={t('xGaps.banners.image')}
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <p
          role={imgErr ? 'alert' : undefined}
          className={imgErr ? 'text-xs text-red-400' : 'text-xs text-fg-subtle'}
        >
          {imgErr ? t(`xGaps.banners.${imgErr}`) : t('xGaps.banners.imageHint')}
        </p>
      </div>
      {progress !== null && <Progress value={progress} label={t('xGaps.common.uploading')} />}
    </FormDialog>
  );
}
