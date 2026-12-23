'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, FileWarning, Plus, Trash2, Upload } from 'lucide-react';
import { AD_CREATIVE_FORMATS, AD_PLACEMENTS, type AdCampaign } from '@zornavo/shared';
import { Badge, Button, ConfirmDialog, Dialog, DialogContent, Field, Input, KpiCard, Progress, Select, Skeleton, StatusBadge, TimeSeriesChart, Tooltip, formatCompact, formatPercent, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { gapsApi } from '@/lib/api-ext/gaps';
import { CREATIVE_ACCEPT, creativeFileError } from '@/lib/creative-file';

/** Kampaniya tafsilotlari: statistika (ko'rishlar/bosishlar kunlar bo'yicha) va kreativlar (qo'shish, tasdiqlash). */
export function AdDetailsDialog({ ad, onClose }: { ad: AdCampaign | null; onClose: () => void }) {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const id = ad?.id ?? '';
  const stats = useQuery({ queryKey: ['ad-stats', id], queryFn: () => opsApi().adStats(id, 30), enabled: !!ad });
  const creatives = useQuery({ queryKey: ['ad-creatives', id], queryFn: () => opsApi().creatives(id), enabled: !!ad });
  const [form, setForm] = useState({ name: '', format: 'audio' as (typeof AD_CREATIVE_FORMATS)[number], placement: 'between_tracks' as (typeof AD_PLACEMENTS)[number], durationSec: '15' });
  // Kreativ fayli: presigned yuklash (POST /admin/ads/creatives/upload) → asset ID kreativga biriktiriladi.
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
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
    if (fileErr) return;
    setBusy('add');
    try {
      const assetId = file ? await uploadFile(file) : null;
      await opsApi().createCreative(id, { name: form.name.trim(), format: form.format, placements: [form.placement], durationMs: form.format === 'audio' || form.format === 'video' ? Number(form.durationSec) * 1000 : null, assetId, status: 'in_review' });
      setForm({ ...form, name: '' });
      setFile(null);
      await refresh();
      toast.success(t('common.created'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const replaceFile = async (cid: string, format: (typeof AD_CREATIVE_FORMATS)[number], f: File) => {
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
  const approve = async (cid: string) => {
    try {
      await opsApi().updateCreative(cid, { status: 'approved' });
      await refresh();
    } catch (e) {
      toast.error(errorText(e, t));
    }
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
      <DialogContent className="sm:max-w-3xl" title={ad?.name ?? ''} description={ad?.advertiser} closeLabel={t('common.close')}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard label={t('cols.impressions')} value={s?.impressions ?? 0} loading={stats.isLoading} format={(v) => formatCompact(v, locale)} />
          <KpiCard label={t('cols.clicks')} value={s?.clicks ?? 0} loading={stats.isLoading} format={(v) => formatCompact(v, locale)} />
          <KpiCard label={t('cols.ctr')} value={s?.ctr ?? 0} loading={stats.isLoading} format={(v) => formatPercent(v, locale, 2)} />
          <KpiCard label={t('xOps.ads.uniqueUsers')} value={s?.uniqueUsers ?? 0} loading={stats.isLoading} format={(v) => formatCompact(v, locale)} />
        </div>
        <div className="mt-4">
          {s ? (
            s.series.length ? (
              <TimeSeriesChart title={t('xOps.ads.daily')} data={s.series} xKey="date" height={200} series={[{ key: 'impressions', label: t('cols.impressions') }, { key: 'clicks', label: t('cols.clicks') }]} valueFormat={(v) => formatCompact(v, locale)} />
            ) : <p className="text-sm text-fg-subtle">{t('xOps.ads.noStats')}</p>
          ) : <Skeleton className="h-48" />}
        </div>
        <h3 className="mb-2 mt-6 text-sm font-semibold text-fg">{t('xOps.ads.creatives')}</h3>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {(creatives.data ?? []).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-fg">{c.name}</span>
              <Badge>{t(`ads.types.${c.format}`)}</Badge>
              <span className="text-xs text-fg-subtle">{c.placements.map((p) => t(`xOps.ads.placements.${p}`)).join(', ')}</span>
              {c.assetId
                ? <span className="inline-flex items-center gap-1 text-xs text-emerald-300"><FileCheck2 className="size-3.5" /> {t('xGaps.creatives.hasFile')}</span>
                : <span className="inline-flex items-center gap-1 text-xs text-amber-300"><FileWarning className="size-3.5" /> {t('xGaps.creatives.noFile')}</span>}
              <StatusBadge status={c.status} />
              <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs text-fg-muted hover:bg-bg-hover hover:text-fg" aria-label={`${t('xGaps.creatives.replace')}: ${c.name}`}>
                <Upload className="size-3.5" /> {busy === c.id ? t('xGaps.common.uploading') : c.assetId ? t('xGaps.creatives.replace') : t('xGaps.creatives.upload')}
                <input type="file" className="sr-only" accept={CREATIVE_ACCEPT[c.format]} disabled={busy !== null} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void replaceFile(c.id, c.format, f); }} />
              </label>
              {c.status !== 'approved' && (c.assetId
                ? <Button size="sm" variant="secondary" onClick={() => void approve(c.id)}>{t('xOps.ads.approve')}</Button>
                : <Tooltip content={t('xGaps.creatives.needFile')}><span><Button size="sm" variant="secondary" disabled>{t('xOps.ads.approve')}</Button></span></Tooltip>)}
              <Button size="sm" variant="danger-ghost" aria-label={`${t('xGaps.creatives.delete')}: ${c.name}`} onClick={() => setRemove({ id: c.id, name: c.name })}><Trash2 /></Button>
            </li>
          ))}
          {creatives.data && !creatives.data.length && <li className="px-4 py-3 text-sm text-fg-subtle">{t('xOps.ads.noCreatives')}</li>}
        </ul>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_170px_90px] sm:items-end">
          <Field label={t('cols.name')}><Input value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label={t('cols.type')}><Select value={form.format} onValueChange={(v) => setForm({ ...form, format: v as typeof form.format })} options={AD_CREATIVE_FORMATS.map((f) => ({ value: f, label: t(`ads.types.${f}`) }))} /></Field>
          <Field label={t('xOps.ads.placement')}><Select value={form.placement} onValueChange={(v) => setForm({ ...form, placement: v as typeof form.placement })} options={AD_PLACEMENTS.map((p) => ({ value: p, label: t(`xOps.ads.placements.${p}`) }))} /></Field>
          <Field label={t('xOps.ads.seconds')}><Input inputMode="numeric" value={form.durationSec} onChange={(e) => setForm({ ...form, durationSec: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></Field>
        </div>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field className="flex-1" label={t('xGaps.creatives.file')} hint={t(`xGaps.creatives.hint.${form.format}`)} error={fileErr ? t(`xGaps.creatives.${fileErr}`) : undefined}>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-sm text-fg-muted hover:border-accent/50">
              <Upload className="size-4" /> <span className="truncate">{file?.name ?? t('xGaps.common.chooseFile')}</span>
              <input type="file" className="sr-only" accept={CREATIVE_ACCEPT[form.format]} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </Field>
          <Button disabled={form.name.trim().length < 2 || !!fileErr || busy !== null} loading={busy === 'add'} onClick={() => void add()}><Plus /> {t('common.create')}</Button>
        </div>
        {progress !== null && <Progress className="mt-3" value={progress} label={t('xGaps.common.uploading')} />}
        <ConfirmDialog open={!!remove} onOpenChange={(o) => !o && setRemove(null)} title={`${t('xGaps.creatives.delete')}: ${remove?.name ?? ''}`} description={t('xGaps.creatives.deleteHint')} confirmLabel={t('xGaps.creatives.delete')} cancelLabel={t('common.cancel')} onConfirm={() => void archive()} />
      </DialogContent>
    </Dialog>
  );
}
