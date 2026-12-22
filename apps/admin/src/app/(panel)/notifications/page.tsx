'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarClock, Send } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Segmented, Select, StatusBadge, Textarea, formatCompact, formatDateTime, formatPercent, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { ResourceTable } from '@/components/resource-table';
import type { PushCampaign } from '@/lib/mock-data';

const SEGMENTS = ['all', 'free', 'premium', 'inactive7', 'artists'] as const;
const REACH = { all: 182_400, free: 151_000, premium: 31_400, inactive7: 41_200, artists: 1_240 } as const;

export default function NotificationsPage() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [segment, setSegment] = useState<(typeof SEGMENTS)[number]>('all');
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState('');
  const valid = title.trim().length >= 3 && body.trim().length >= 3 && (mode === 'now' || (at && Date.parse(at) > Date.now()));
  const submit = async () => {
    const c: PushCampaign = { id: `push_${Date.now()}`, title: title.trim(), body: body.trim(), segment, status: mode === 'now' ? 'sent' : 'scheduled', sendAt: mode === 'now' ? new Date().toISOString() : new Date(at).toISOString(), reach: mode === 'now' ? REACH[segment] : 0, opened: 0 };
    await api.create('pushCampaigns', c);
    qc.setQueryData<PushCampaign[]>(['res', 'pushCampaigns'], (l) => [c, ...(l ?? [])]);
    setTitle(''); setBody(''); setAt('');
    toast.success(mode === 'now' ? t('notifications.sentMsg') : t('notifications.scheduled'));
  };
  return (
    <>
      <PageHeader title={t('notifications.title')} description={t('notifications.subtitle')} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader title={t('notifications.compose')} />
          <CardBody className="flex flex-col gap-4">
            <Field label={t('notifications.titleField')} hint={`${title.length}/65`}><Input value={title} maxLength={65} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label={t('notifications.body')} hint={`${body.length}/178`}><Textarea rows={3} value={body} maxLength={178} onChange={(e) => setBody(e.target.value)} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('notifications.segment')} hint={`≈ ${formatCompact(REACH[segment], locale)}`}><Select value={segment} onValueChange={(v) => setSegment(v as typeof segment)} options={SEGMENTS.map((s) => ({ value: s, label: t(`notifications.segments.${s}`) }))} /></Field>
              <Field label={t('notifications.sendAt')}>
                <div className="flex flex-col gap-2">
                  <Segmented label={t('notifications.sendAt')} value={mode} onChange={setMode} options={[{ value: 'now', label: t('notifications.now') }, { value: 'later', label: t('notifications.later') }]} />
                  {mode === 'later' && <Input type="datetime-local" aria-label={t('notifications.sendAt')} value={at} onChange={(e) => setAt(e.target.value)} />}
                </div>
              </Field>
            </div>
            <div className="flex justify-end"><Button disabled={!valid} onClick={() => void submit()}>{mode === 'now' ? <><Send /> {t('notifications.send')}</> : <><CalendarClock /> {t('notifications.later')}</>}</Button></div>
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title={t('notifications.preview')} />
          <CardBody>
            <div className="rounded-[1.75rem] border-4 border-white/10 bg-gradient-to-b from-zinc-800 to-zinc-900 p-3 pt-8">
              <div className="flex gap-2.5 rounded-2xl bg-white/10 p-3 backdrop-blur">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-black"><Bell className="size-4" /></span>
                <div className="min-w-0">
                  <p className="flex justify-between text-[11px] text-white/60"><span>Zornavo</span><span>{t('notifications.now').toLowerCase()}</span></p>
                  <p className="truncate text-sm font-semibold text-white">{title || t('notifications.titleField')}</p>
                  <p className="line-clamp-2 text-xs text-white/80">{body || t('notifications.body')}</p>
                </div>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
      <div className="mt-6">
        <ResourceTable
          resource="pushCampaigns"
          label={t('notifications.title')}
          searchText={(c) => `${c.title} ${c.body}`}
          initialSort={{ id: 'at', dir: 'desc' }}
          columns={[
            { id: 'title', header: t('cols.title'), primary: true, cell: (c) => <span className="flex flex-col"><span className="font-medium text-fg">{c.title}</span><span className="text-xs text-fg-subtle">{c.body}</span></span> },
            { id: 'seg', header: t('notifications.segment'), cell: (c) => t(`notifications.segments.${c.segment}`) },
            { id: 'at', header: t('notifications.sendAt'), sortValue: (c) => c.sendAt, cell: (c) => formatDateTime(c.sendAt, locale) },
            { id: 'reach', header: t('notifications.reach'), align: 'right', sortValue: (c) => c.reach, cell: (c) => formatCompact(c.reach, locale), hideOnMobile: true },
            { id: 'open', header: t('notifications.opened'), align: 'right', cell: (c) => (c.reach ? formatPercent(c.opened / c.reach, locale, 1) : '—'), hideOnMobile: true },
            { id: 'status', header: t('cols.status'), cell: (c) => <StatusBadge status={c.status} /> },
          ]}
        />
      </div>
    </>
  );
}
