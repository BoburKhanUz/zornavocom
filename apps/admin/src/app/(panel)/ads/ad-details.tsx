'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  FileCheck2,
  FileWarning,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { AD_CREATIVE_FORMATS, type AdCampaign, type AdCreativeView } from '@zornavo/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  KpiCard,
  Progress,
  Select,
  Skeleton,
  StatusBadge,
  TimeSeriesChart,
  Tooltip,
  formatCompact,
  formatPercent,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { gapsApi } from '@/lib/api-ext/gaps';
import { CREATIVE_ACCEPT, creativeFileError } from '@/lib/creative-file';
import {
  assetErrorKey,
  canApprove,
  isHttpUrl,
  placementsFor,
  type CreativeFormat,
  type CreativePlacement,
} from '@/lib/ad-creatives';
import {
  changedFields,
  creativeForm,
  creativePayload,
  intIn,
  isEmptyPatch,
} from '@/lib/edit-forms';
import { CheckGroup, EditButton, FormDialog } from '@/components/edit-form';

type Format = CreativeFormat;
type Placement = CreativePlacement;

/** Kampaniya tafsilotlari: statistika (ko'rishlar/bosishlar kunlar bo'yicha) va kreativlar (qo'shish, tasdiqlash). */
export function AdDetailsDialog({ ad, onClose }: { ad: AdCampaign | null; onClose: () => void }) {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const id = ad?.id ?? '';
  const stats = useQuery({
    queryKey: ['ad-stats', id],
    queryFn: () => opsApi().adStats(id, 30),
    enabled: !!ad,
  });
  const creatives = useQuery({
    queryKey: ['ad-creatives', id],
    queryFn: () => opsApi().creatives(id),
    enabled: !!ad,
  });
  const [form, setForm] = useState({
    name: '',
    format: 'audio' as Format,
    placement: 'between_tracks' as Placement,
    durationSec: '15',
    clickUrl: '',
    skippableSec: '',
  });
  const isVideo = form.format === 'video';
  const clickErr =
    form.clickUrl.trim() && !isHttpUrl(form.clickUrl.trim())
      ? t('xOps.ads.clickUrlInvalid')
      : undefined;
  // Kreativ fayli: presigned yuklash (POST /admin/ads/creatives/upload) → asset ID kreativga biriktiriladi.
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdCreativeView | null>(null);
  const [remove, setRemove] = useState<{ id: string; name: string } | null>(null);
  const fileErr = file ? creativeFileError(form.format, file) : null;
  const refresh = () => qc.invalidateQueries({ queryKey: ['ad-creatives', id] });
  const uploadFile = async (f: File) => {
    setProgress(0);
    try {
      return await gapsApi().uploadCreative(f, (p) => setProgress(p));
    } finally {
      setProgress(null);
    }
  };
  const add = async () => {
    if (fileErr || clickErr) return;
    setBusy('add');
    try {
      const assetId = file ? await uploadFile(file) : null;
      await opsApi().createCreative(id, {
        name: form.name.trim(),
        format: form.format,
        placements: [form.placement],
        // Video davomiyligi transkoddan keyin fayldan olinadi (worker); audio — qo'lda.
        durationMs: form.format === 'audio' ? Number(form.durationSec) * 1000 : null,
        skippableAfterMs: isVideo && form.skippableSec ? Number(form.skippableSec) * 1000 : null,
        clickUrl: form.clickUrl.trim() || null,
        assetId,
        status: 'in_review',
      });
      setForm({ ...form, name: '', clickUrl: '', skippableSec: '' });
      setFile(null);
      await refresh();
      toast.success(t('common.created'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const replaceFile = async (
    cid: string,
    format: (typeof AD_CREATIVE_FORMATS)[number],
    f: File,
  ) => {
    const err = creativeFileError(format, f);
    if (err) return toast.error(t(`xGaps.creatives.${err}`));
    setBusy(cid);
    try {
      const assetId = await uploadFile(f);
      await opsApi().updateCreative(cid, { assetId });
      await refresh();
      toast.success(t('xGaps.creatives.fileSaved'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const decide = async (cid: string, status: 'approved' | 'rejected') => {
    try {
      await opsApi().updateCreative(cid, { status });
      await refresh();
      toast.success(t(status === 'approved' ? 'xOps.ads.approved' : 'xOps.ads.rejected'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const assetLabel = (c: AdCreativeView) => {
    if (!c.assetId)
      return (
        <span className="inline-flex items-center gap-1 text-xs text-amber-300">
          <FileWarning className="size-3.5" /> {t('xGaps.creatives.noFile')}
        </span>
      );
    if (c.format !== 'video' || !c.assetStatus || c.assetStatus === 'ready')
      return (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
          <FileCheck2 className="size-3.5" />{' '}
          {c.format === 'video' ? t('xOps.ads.asset.ready') : t('xGaps.creatives.hasFile')}
        </span>
      );
    if (c.assetStatus === 'failed') {
      return (
        <span role="status" className="inline-flex items-center gap-1 text-xs text-rose-300">
          <AlertTriangle className="size-3.5" />{' '}
          {t(`xOps.ads.assetErrors.${assetErrorKey(c.assetError)}`)}
        </span>
      );
    }
    const st =
      (['pending_upload', 'uploaded', 'processing', 'deleted'] as const).find(
        (x) => x === c.assetStatus,
      ) ?? 'processing';
    return (
      <span role="status" className="inline-flex items-center gap-1 text-xs text-sky-300">
        <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />{' '}
        {t(`xOps.ads.asset.${st}`)}
      </span>
    );
  };
  const archive = async () => {
    if (!remove) return;
    try {
      await gapsApi().deleteCreative(remove.id);
      await refresh();
      toast.success(t('xGaps.creatives.deleted'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
    setRemove(null);
  };
  const s = stats.data;
  return (
    <Dialog open={!!ad} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-3xl"
        title={ad?.name ?? ''}
        description={ad?.advertiser}
        closeLabel={t('common.close')}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <KpiCard
            label={t('cols.impressions')}
            value={s?.impressions ?? 0}
            loading={stats.isLoading}
            format={(v) => formatCompact(v, locale)}
          />
          <KpiCard
            label={t('cols.clicks')}
            value={s?.clicks ?? 0}
            loading={stats.isLoading}
            format={(v) => formatCompact(v, locale)}
          />
          <KpiCard
            label={t('cols.ctr')}
            value={s?.ctr ?? 0}
            loading={stats.isLoading}
            format={(v) => formatPercent(v, locale, 2)}
          />
          <KpiCard
            label={t('xOps.ads.uniqueUsers')}
            value={s?.uniqueUsers ?? 0}
            loading={stats.isLoading}
            format={(v) => formatCompact(v, locale)}
          />
          <KpiCard
            label={t('xOps.ads.completionRate')}
            value={s?.completionRate ?? 0}
            loading={stats.isLoading}
            format={(v) => formatPercent(v, locale, 1)}
          />
          <KpiCard
            label={t('xOps.ads.skipped')}
            value={s?.skipped ?? 0}
            loading={stats.isLoading}
            format={(v) => formatCompact(v, locale)}
          />
        </div>
        <div className="mt-4">
          {s ? (
            s.series.length ? (
              <TimeSeriesChart
                title={t('xOps.ads.daily')}
                data={s.series}
                xKey="date"
                height={200}
                series={[
                  { key: 'impressions', label: t('cols.impressions') },
                  { key: 'clicks', label: t('cols.clicks') },
                ]}
                valueFormat={(v) => formatCompact(v, locale)}
              />
            ) : (
              <p className="text-sm text-fg-subtle">{t('xOps.ads.noStats')}</p>
            )
          ) : (
            <Skeleton className="h-48" />
          )}
        </div>
        {s && s.byCreative.length > 0 && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <caption className="px-4 py-2 text-left text-sm font-semibold text-fg">
                {t('xOps.ads.byCreative')}
              </caption>
              <thead className="text-xs text-fg-subtle">
                <tr className="border-t border-line">
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    {t('cols.name')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-left font-medium">
                    {t('xOps.ads.format')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t('cols.impressions')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t('cols.clicks')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    {t('xOps.ads.completed')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    {t('xOps.ads.skipped')}
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {s.byCreative.map((r) => (
                  <tr key={r.creativeId} className="border-t border-line">
                    <th
                      scope="row"
                      className="max-w-[16rem] truncate px-4 py-2 text-left font-normal text-fg"
                    >
                      {r.name}
                    </th>
                    <td className="px-2 py-2 text-fg-muted">
                      {r.format ? t(`ads.types.${r.format}`) : ''}
                    </td>
                    <td className="px-2 py-2 text-right">{formatCompact(r.impressions, locale)}</td>
                    <td className="px-2 py-2 text-right">{formatCompact(r.clicks, locale)}</td>
                    <td className="px-2 py-2 text-right">{formatCompact(r.completed, locale)}</td>
                    <td className="px-4 py-2 text-right">{formatCompact(r.skipped, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3 className="mb-2 mt-6 text-sm font-semibold text-fg">{t('xOps.ads.creatives')}</h3>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {(creatives.data ?? []).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
              <span className="min-w-[10rem] flex-1 truncate text-fg" title={c.name}>
                {c.name}
              </span>
              <Badge>{t(`ads.types.${c.format}`)}</Badge>
              <span className="text-xs text-fg-subtle">
                {c.placements.map((p) => t(`xOps.ads.placements.${p}`)).join(', ')}
              </span>
              {assetLabel(c)}
              <StatusBadge status={c.status} />
              <label
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs text-fg-muted hover:bg-bg-hover hover:text-fg"
                aria-label={`${t('xGaps.creatives.replace')}: ${c.name}`}
              >
                <Upload className="size-3.5" />{' '}
                {busy === c.id
                  ? t('xGaps.common.uploading')
                  : c.assetId
                    ? t('xGaps.creatives.replace')
                    : t('xGaps.creatives.upload')}
                <input
                  type="file"
                  className="sr-only"
                  accept={CREATIVE_ACCEPT[c.format]}
                  disabled={busy !== null}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void replaceFile(c.id, c.format, f);
                  }}
                />
              </label>
              {c.status !== 'approved' &&
                (canApprove(c) ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void decide(c.id, 'approved')}
                  >
                    {t('xOps.ads.approve')}
                  </Button>
                ) : (
                  <Tooltip
                    content={
                      c.assetId ? t('xOps.ads.videoNotReady') : t('xGaps.creatives.needFile')
                    }
                  >
                    <span>
                      <Button size="sm" variant="secondary" disabled>
                        {t('xOps.ads.approve')}
                      </Button>
                    </span>
                  </Tooltip>
                ))}
              {c.status === 'in_review' && (
                <Button size="sm" variant="ghost" onClick={() => void decide(c.id, 'rejected')}>
                  {t('xOps.ads.reject')}
                </Button>
              )}
              <EditButton name={c.name} onClick={() => setEditing(c)} />
              <Button
                size="sm"
                variant="danger-ghost"
                aria-label={`${t('xGaps.creatives.delete')}: ${c.name}`}
                onClick={() => setRemove({ id: c.id, name: c.name })}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
          {creatives.data && !creatives.data.length && (
            <li className="px-4 py-3 text-sm text-fg-subtle">{t('xOps.ads.noCreatives')}</li>
          )}
        </ul>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_170px_110px] sm:items-end">
          <Field label={t('cols.name')}>
            <Input
              value={form.name}
              maxLength={200}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label={t('cols.type')}>
            <Select
              value={form.format}
              onValueChange={(v) => {
                const format = v as Format;
                const allowed = placementsFor(format);
                setForm({
                  ...form,
                  format,
                  placement: allowed.includes(form.placement) ? form.placement : allowed[0]!,
                });
              }}
              options={AD_CREATIVE_FORMATS.map((f) => ({ value: f, label: t(`ads.types.${f}`) }))}
            />
          </Field>
          <Field label={t('xOps.ads.placement')}>
            <Select
              value={form.placement}
              disabled={isVideo}
              onValueChange={(v) => setForm({ ...form, placement: v as Placement })}
              options={placementsFor(form.format).map((p) => ({
                value: p,
                label: t(`xOps.ads.placements.${p}`),
              }))}
            />
          </Field>
          {isVideo ? (
            <Field label={t('xOps.ads.skippableSec')}>
              <Input
                inputMode="numeric"
                value={form.skippableSec}
                placeholder="5"
                aria-describedby="skippable-hint"
                onChange={(e) =>
                  setForm({ ...form, skippableSec: e.target.value.replace(/\D/g, '').slice(0, 2) })
                }
              />
            </Field>
          ) : (
            <Field label={t('xOps.ads.seconds')}>
              <Input
                inputMode="numeric"
                value={form.durationSec}
                disabled={form.format !== 'audio'}
                onChange={(e) =>
                  setForm({ ...form, durationSec: e.target.value.replace(/\D/g, '').slice(0, 3) })
                }
              />
            </Field>
          )}
        </div>
        {isVideo && (
          <p id="skippable-hint" className="mt-1.5 text-xs text-fg-subtle">
            {t('xOps.ads.skippableSec')}: {t('xOps.ads.skippableHint')}
          </p>
        )}
        <Field
          className="mt-3"
          label={t('xOps.ads.clickUrl')}
          hint={t('xOps.ads.clickUrlHint')}
          error={clickErr}
        >
          <Input
            type="url"
            inputMode="url"
            value={form.clickUrl}
            maxLength={1000}
            placeholder="https://"
            onChange={(e) => setForm({ ...form, clickUrl: e.target.value })}
          />
        </Field>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field
            className="flex-1"
            label={t('xGaps.creatives.file')}
            hint={isVideo ? t('xOps.ads.videoHint') : t(`xGaps.creatives.hint.${form.format}`)}
            error={fileErr ? t(`xGaps.creatives.${fileErr}`) : undefined}
          >
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-sm text-fg-muted hover:border-accent/50">
              <Upload className="size-4" />{' '}
              <span className="truncate">{file?.name ?? t('xGaps.common.chooseFile')}</span>
              <input
                type="file"
                className="sr-only"
                accept={CREATIVE_ACCEPT[form.format]}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </Field>
          <Button
            disabled={form.name.trim().length < 2 || !!fileErr || !!clickErr || busy !== null}
            loading={busy === 'add'}
            onClick={() => void add()}
          >
            <Plus /> {t('common.create')}
          </Button>
        </div>
        {progress !== null && (
          <Progress className="mt-3" value={progress} label={t('xGaps.common.uploading')} />
        )}
        {editing && (
          <CreativeDialog
            key={editing.id}
            creative={editing}
            onSaved={refresh}
            onClose={() => setEditing(null)}
          />
        )}
        <ConfirmDialog
          open={!!remove}
          onOpenChange={(o) => !o && setRemove(null)}
          title={`${t('xGaps.creatives.delete')}: ${remove?.name ?? ''}`}
          description={t('xGaps.creatives.deleteHint')}
          confirmLabel={t('xGaps.creatives.delete')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => void archive()}
        />
      </DialogContent>
    </Dialog>
  );
}

function CreativeDialog({
  creative,
  onSaved,
  onClose,
}: {
  creative: AdCreativeView;
  onSaved: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useT();
  const { format } = creative;
  const [initial] = useState(() => creativeForm(creative));
  const [f, setF] = useState(initial);
  const url = f.clickUrl.trim();
  const urlOk = !url || isHttpUrl(url);
  // Tegilmagan qiymat (masalan faylidan o'qilgan 14.7 s) tekshirilmaydi.
  const durationOk =
    format !== 'audio' ||
    f.durationSec === initial.durationSec ||
    f.durationSec === '' ||
    intIn(f.durationSec, 1, 120);
  const skipOk =
    format !== 'video' ||
    f.skippableSec === initial.skippableSec ||
    f.skippableSec === '' ||
    intIn(f.skippableSec, 0, 120);
  const allowed = placementsFor(format);
  const save = async () => {
    const patch = changedFields(creativePayload(initial, format), creativePayload(f, format));
    if (isEmptyPatch(patch)) return;
    await opsApi().updateCreative(creative.id, patch);
    await onSaved();
    toast.success(t('common.saved'));
  };
  return (
    <FormDialog
      title={t('xEdit.ads.editCreative')}
      valid={f.name.trim().length >= 2 && f.placements.length > 0 && urlOk && durationOk && skipOk}
      onSave={save}
      onClose={onClose}
    >
      <Field label={t('cols.name')}>
        <Input
          value={f.name}
          maxLength={200}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </Field>
      <CheckGroup
        legend={t('xOps.ads.placement')}
        options={allowed.map((p) => ({
          value: p,
          label: t(`xOps.ads.placements.${p}`),
          disabled: allowed.length === 1,
        }))}
        value={f.placements}
        onChange={(placements) => setF({ ...f, placements })}
      />
      <Field
        label={t('xOps.ads.clickUrl')}
        hint={t('xOps.ads.clickUrlHint')}
        error={!urlOk ? t('xOps.ads.clickUrlInvalid') : undefined}
      >
        <Input
          type="url"
          value={f.clickUrl}
          maxLength={1000}
          placeholder="https://"
          onChange={(e) => setF({ ...f, clickUrl: e.target.value })}
        />
      </Field>
      {format === 'audio' && (
        <Field
          label={t('xOps.ads.seconds')}
          error={!durationOk ? t('xEdit.range', { min: 1, max: 120 }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.durationSec}
            onChange={(e) => setF({ ...f, durationSec: e.target.value.trim() })}
          />
        </Field>
      )}
      {format === 'video' && (
        <Field
          label={t('xOps.ads.skippableSec')}
          hint={t('xOps.ads.skippableHint')}
          error={!skipOk ? t('xEdit.range', { min: 0, max: 120 }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.skippableSec}
            onChange={(e) => setF({ ...f, skippableSec: e.target.value.trim() })}
          />
        </Field>
      )}
    </FormDialog>
  );
}
