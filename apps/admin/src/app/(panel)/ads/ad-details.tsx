'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { AD_CREATIVE_FORMATS, AD_PLACEMENTS, type AdCampaign } from '@zornavo/shared';
import { Badge, Button, Dialog, DialogContent, Field, Input, KpiCard, Select, Skeleton, StatusBadge, TimeSeriesChart, formatCompact, formatPercent, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';

/** Kampaniya tafsilotlari: statistika (ko'rishlar/bosishlar kunlar bo'yicha) va kreativlar (qo'shish, tasdiqlash). */
export function AdDetailsDialog({ ad, onClose }: { ad: AdCampaign | null; onClose: () => void }) {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const id = ad?.id ?? '';
  const stats = useQuery({ queryKey: ['ad-stats', id], queryFn: () => opsApi().adStats(id, 30), enabled: !!ad });
  const creatives = useQuery({ queryKey: ['ad-creatives', id], queryFn: () => opsApi().creatives(id), enabled: !!ad });
  const [form, setForm] = useState({ name: '', format: 'audio' as (typeof AD_CREATIVE_FORMATS)[number], placement: 'between_tracks' as (typeof AD_PLACEMENTS)[number], durationSec: '15' });
  const add = async () => {
    try {
      await opsApi().createCreative(id, { name: form.name.trim(), format: form.format, placements: [form.placement], durationMs: form.format === 'audio' || form.format === 'video' ? Number(form.durationSec) * 1000 : null, status: 'in_review' });
      setForm({ ...form, name: '' });
      await qc.invalidateQueries({ queryKey: ['ad-creatives', id] });
      toast.success(t('common.created'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const approve = async (cid: string) => {
    try {
      await opsApi().updateCreative(cid, { status: 'approved' });
      await qc.invalidateQueries({ queryKey: ['ad-creatives', id] });
    } catch (e) {
      toast.error(errorText(e, t));
    }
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
              <StatusBadge status={c.status} />
              {c.status !== 'approved' && <Button size="sm" variant="secondary" onClick={() => void approve(c.id)}>{t('xOps.ads.approve')}</Button>}
            </li>
          ))}
          {creatives.data && !creatives.data.length && <li className="px-4 py-3 text-sm text-fg-subtle">{t('xOps.ads.noCreatives')}</li>}
        </ul>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_170px_90px_auto] sm:items-end">
          <Field label={t('cols.name')}><Input value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label={t('cols.type')}><Select value={form.format} onValueChange={(v) => setForm({ ...form, format: v as typeof form.format })} options={AD_CREATIVE_FORMATS.map((f) => ({ value: f, label: t(`ads.types.${f}`) }))} /></Field>
          <Field label={t('xOps.ads.placement')}><Select value={form.placement} onValueChange={(v) => setForm({ ...form, placement: v as typeof form.placement })} options={AD_PLACEMENTS.map((p) => ({ value: p, label: t(`xOps.ads.placements.${p}`) }))} /></Field>
          <Field label={t('xOps.ads.seconds')}><Input inputMode="numeric" value={form.durationSec} onChange={(e) => setForm({ ...form, durationSec: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></Field>
          <Button disabled={form.name.trim().length < 2} onClick={() => void add()}><Plus /> {t('common.create')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
