'use client';
import { useState } from 'react';
import { BarChart3, Image as ImageIcon, Music, Pause, Play, Plus, Video } from 'lucide-react';
import { LOCALES, type AdCampaign } from '@zornavo/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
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
import { errorText } from '@/lib/api-ext/error-text';
import { adForm, adPayload, changedFields, intIn, isEmptyPatch } from '@/lib/edit-forms';
import { useInvalidate, useResource, useUpdateRow } from '@/lib/hooks';
import { DeleteButton, EditButton, FormDialog } from '@/components/edit-form';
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
  const invalidate = useInvalidate();
  const q = useResource('ads');
  const upd = useUpdateRow('ads');
  const [editing, setEditing] = useState<AdCampaign | 'new' | null>(null);
  const [archiving, setArchiving] = useState<AdCampaign | null>(null);
  const [details, setDetails] = useState<AdCampaign | null>(null);
  const totals = (q.data ?? []).reduce(
    (a, c) => ({ imp: a.imp + c.stats.impressions, clk: a.clk + c.stats.clicks }),
    { imp: 0, clk: 0 },
  );
  const archive = async (a: AdCampaign) => {
    try {
      await getApi().remove('ads', a.id);
      await invalidate('ads');
      toast.success(t('xEdit.ads.archived'));
      setArchiving(null);
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <PageHeader
        title={t('ads.title')}
        description={t('ads.subtitle')}
        actions={
          can('ads.manage') && (
            <Button onClick={() => setEditing('new')}>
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
            id: 'when',
            header: t('cols.schedule'),
            sortValue: (a) => a.startsAt,
            cell: (a) => (
              <span className="flex flex-col">
                <span className="whitespace-nowrap">
                  {`${formatDate(a.startsAt, locale, { day: 'numeric', month: 'short' })} – ${formatDate(a.endsAt, locale, { day: 'numeric', month: 'short' })}`}
                </span>
                <span className="text-xs text-fg-subtle">
                  {t('ads.frequencyHint', { n: a.frequencyEveryNTracks })}
                </span>
              </span>
            ),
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
                size="icon-sm"
                variant="ghost"
                title={t('xOps.ads.details')}
                aria-label={`${t('xOps.ads.details')}: ${a.name}`}
                onClick={() => setDetails(a)}
              >
                <BarChart3 />
              </Button>
              <EditButton name={a.name} onClick={() => setEditing(a)} />
              {a.status === 'active' ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t('ads.pause')}
                  aria-label={`${t('ads.pause')}: ${a.name}`}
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
                  <Pause />
                </Button>
              ) : a.status === 'paused' ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t('ads.resume')}
                  aria-label={`${t('ads.resume')}: ${a.name}`}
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
                  <Play />
                </Button>
              ) : null}
              <DeleteButton
                name={a.name}
                title={t('xEdit.ads.archive')}
                onClick={() => setArchiving(a)}
              />
            </span>
          )
        }
      />
      <AdDetailsDialog ad={details} onClose={() => setDetails(null)} />
      {editing && (
        <CampaignDialog
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!archiving}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t('xEdit.ads.archiveTitle', { name: archiving?.name ?? '' })}
        description={t('xEdit.ads.archiveBody')}
        confirmLabel={t('xEdit.ads.archive')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => archiving && archive(archiving)}
      />
    </>
  );
}

function CampaignDialog({ row, onClose }: { row: AdCampaign | null; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [initial] = useState(() => adForm(row));
  const [form, setForm] = useState(initial);
  const urlOk =
    /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(form.url.trim()) || (!!row && form.url === initial.url);
  const datesOk = !form.start || !form.end || form.end >= form.start;
  const everyOk = intIn(form.every, 1, 50);
  const advertiserOk =
    form.advertiser.trim().length >= 2 || (!!row && form.advertiser === initial.advertiser);
  const valid =
    form.name.trim().length >= 2 &&
    advertiserOk &&
    urlOk &&
    !!form.start &&
    !!form.end &&
    datesOk &&
    everyOk;
  const save = async () => {
    if (row) {
      const patch = changedFields(adPayload(initial), adPayload(form));
      if (isEmptyPatch(patch)) return;
      await getApi().update('ads', row.id, patch);
    } else {
      await getApi().create('ads', {
        id: `ad_${Date.now()}`,
        ...adPayload(form),
        status: 'scheduled',
        targeting: {
          languages: [...LOCALES],
          cities: [],
          ageMin: 13,
          ageMax: 99,
          devices: ['android', 'ios', 'web'],
        },
        dailyCap: null,
        stats: { impressions: 0, clicks: 0, completed: 0 },
      });
    }
    toast.success(t('ads.saved'));
    await invalidate('ads');
  };
  return (
    <FormDialog
      title={row ? t('xEdit.ads.edit') : t('ads.new')}
      isNew={!row}
      valid={valid}
      onSave={save}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('cols.name')}>
          <Input
            value={form.name}
            maxLength={120}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label={t('ads.advertiser')}>
          <Input
            value={form.advertiser}
            maxLength={120}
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
          error={!everyOk ? t('xEdit.range', { min: 1, max: 50 }) : undefined}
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
        <Field label={t('ads.end')} error={!datesOk ? t('xEdit.datesInvalid') : undefined}>
          <DateInput
            value={form.end}
            min={form.start || undefined}
            onChange={(v) => setForm({ ...form, end: v })}
          />
        </Field>
      </div>
    </FormDialog>
  );
}
