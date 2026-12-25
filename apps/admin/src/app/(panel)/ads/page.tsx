'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, Image as ImageIcon, Music, Pause, Play, Plus, Video } from 'lucide-react';
import { LOCALES, type AdCampaign } from '@zornavo/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DateInput,
  Field,
  Input,
  KpiCard,
  PageHeader,
  Select,
  StatusBadge,
  formatCompact,
  formatDate,
  formatPercent,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource, useUpdateRow } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';
import { AdDetailsDialog } from './ad-details';

const TYPE_ICON = {
  banner: ImageIcon,
  video: Video,
  player_cover: ImageIcon,
  audio: Music,
} as const;

export default function AdsPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('ads');
  const upd = useUpdateRow('ads');
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<AdCampaign | null>(null);
  const [form, setForm] = useState({
    name: '',
    advertiser: '',
    type: 'video' as AdCampaign['type'],
    url: 'https://',
    every: '4',
    start: '',
    end: '',
  });
  const urlOk = /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(form.url);
  const valid =
    form.name.trim().length >= 3 &&
    form.advertiser.trim() &&
    urlOk &&
    form.start &&
    form.end &&
    form.end > form.start &&
    Number(form.every) >= 1;
  const totals = (q.data ?? []).reduce(
    (a, c) => ({ imp: a.imp + c.stats.impressions, clk: a.clk + c.stats.clicks }),
    { imp: 0, clk: 0 },
  );
  const create = async () => {
    const ad: AdCampaign = {
      id: `ad_${Date.now()}`,
      name: form.name.trim(),
      advertiser: form.advertiser.trim(),
      type: form.type,
      status: 'scheduled',
      startsAt: new Date(form.start).toISOString(),
      endsAt: new Date(form.end).toISOString(),
      targeting: {
        languages: [...LOCALES],
        cities: [],
        ageMin: 13,
        ageMax: 99,
        devices: ['android', 'ios', 'web'],
      },
      frequencyEveryNTracks: Number(form.every),
      dailyCap: null,
      clickUrl: form.url,
      stats: { impressions: 0, clicks: 0, completed: 0 },
    };
    const saved = ((await api.create('ads', ad)) as AdCampaign | undefined) ?? ad;
    qc.setQueryData<AdCampaign[]>(['res', 'ads'], (l) => [saved, ...(l ?? [])]);
    setOpen(false);
    toast.success(t('ads.saved'));
  };
  return (
    <>
      <PageHeader
        title={t('ads.title')}
        description={t('ads.subtitle')}
        actions={
          can('ads.manage') && (
            <Button onClick={() => setOpen(true)}>
              <Plus /> {t('ads.new')}
            </Button>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KpiCard
          label={t('cols.impressions')}
          value={totals.imp}
          format={(v) => formatCompact(v, locale)}
          loading={q.isLoading}
        />
        <KpiCard
          label={t('cols.clicks')}
          value={totals.clk}
          format={(v) => formatCompact(v, locale)}
          loading={q.isLoading}
        />
        <KpiCard
          label={t('cols.ctr')}
          value={totals.imp ? totals.clk / totals.imp : 0}
          format={(v) => formatPercent(v, locale, 2)}
          loading={q.isLoading}
        />
      </div>
      <ResourceTable
        resource="ads"
        label={t('ads.title')}
        searchText={(a) => `${a.name} ${a.advertiser}`}
        columns={[
          {
            id: 'name',
            header: t('cols.name'),
            primary: true,
            sortValue: (a) => a.name,
            cell: (a) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">{a.name}</span>
                <span className="text-xs text-fg-subtle">{a.advertiser}</span>
              </span>
            ),
          },
          {
            id: 'type',
            header: t('cols.type'),
            cell: (a) => {
              const I = TYPE_ICON[a.type];
              return (
                <Badge>
                  <I className="size-3" /> {t(`ads.types.${a.type}`)}
                </Badge>
              );
            },
          },
          {
            id: 'freq',
            header: t('ads.frequency'),
            cell: (a) => t('ads.frequencyHint', { n: a.frequencyEveryNTracks }),
            hideOnMobile: true,
          },
          {
            id: 'when',
            header: t('cols.schedule'),
            sortValue: (a) => a.startsAt,
            cell: (a) =>
              `${formatDate(a.startsAt, locale, { day: 'numeric', month: 'short' })} – ${formatDate(a.endsAt, locale, { day: 'numeric', month: 'short' })}`,
            hideOnMobile: true,
          },
          {
            id: 'imp',
            header: t('cols.impressions'),
            align: 'right',
            sortValue: (a) => a.stats.impressions,
            cell: (a) => formatCompact(a.stats.impressions, locale),
          },
          {
            id: 'ctr',
            header: t('cols.ctr'),
            align: 'right',
            sortValue: (a) => (a.stats.impressions ? a.stats.clicks / a.stats.impressions : 0),
            cell: (a) =>
              a.stats.impressions
                ? formatPercent(a.stats.clicks / a.stats.impressions, locale, 2)
                : '—',
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (a) => <StatusBadge status={a.status} />,
          },
        ]}
        rowActions={(a) =>
          can('ads.manage') && (
            <span className="flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('xOps.ads.details')}
                onClick={() => setDetails(a)}
              >
                <BarChart3 /> <span className="hidden xl:inline">{t('xOps.ads.details')}</span>
              </Button>
              {a.status === 'active' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    upd(
                      a.id,
                      { status: 'paused' },
                      {
                        message: t('ads.paused'),
                        undoLabel: t('common.undo'),
                        before: { status: 'active' },
                      },
                    )
                  }
                >
                  <Pause /> {t('ads.pause')}
                </Button>
              ) : a.status === 'paused' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    upd(
                      a.id,
                      { status: 'active' },
                      {
                        message: t('ads.resumed'),
                        undoLabel: t('common.undo'),
                        before: { status: 'paused' },
                      },
                    )
                  }
                >
                  <Play /> {t('ads.resume')}
                </Button>
              ) : null}
            </span>
          )
        }
      />
      <AdDetailsDialog ad={details} onClose={() => setDetails(null)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={t('ads.new')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!valid} onClick={() => void create()}>
                {t('common.create')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('cols.name')}>
              <Input
                value={form.name}
                maxLength={80}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label={t('ads.advertiser')}>
              <Input
                value={form.advertiser}
                maxLength={80}
                onChange={(e) => setForm({ ...form, advertiser: e.target.value })}
              />
            </Field>
            <Field label={t('cols.type')}>
              <Select
                value={form.type}
                onValueChange={(v) => setForm({ ...form, type: v as AdCampaign['type'] })}
                options={(['video', 'audio', 'banner', 'player_cover'] as const).map((x) => ({
                  value: x,
                  label: t(`ads.types.${x}`),
                }))}
              />
            </Field>
            <Field
              label={t('ads.frequency')}
              hint={t('ads.frequencyHint', { n: form.every || 'N' })}
            >
              <Input
                inputMode="numeric"
                value={form.every}
                onChange={(e) => setForm({ ...form, every: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
            <Field
              className="sm:col-span-2"
              label="URL"
              error={form.url.length > 8 && !urlOk ? t('validation.url') : undefined}
            >
              <Input
                type="url"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
            </Field>
            <Field label={t('ads.start')}>
              <DateInput value={form.start} onChange={(v) => setForm({ ...form, start: v })} />
            </Field>
            <Field
              label={t('ads.end')}
              error={
                form.end && form.start && form.end <= form.start
                  ? t('validation.invalid')
                  : undefined
              }
            >
              <DateInput
                value={form.end}
                min={form.start || undefined}
                onChange={(v) => setForm({ ...form, end: v })}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
