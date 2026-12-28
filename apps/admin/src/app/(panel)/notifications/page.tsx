'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarClock, Send, XCircle } from 'lucide-react';
import { LOCALES, PUSH_SEGMENTS, type Locale } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DateTimeInput,
  Field,
  Input,
  PageHeader,
  Segmented,
  Select,
  StatusBadge,
  Textarea,
  formatCompact,
  formatDateTime,
  formatPercent,
  toast,
  todayIn,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi, type PushAudience } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';

const LANG_LABEL: Record<Locale, string> = {
  'uz-Latn': 'Oʻzbek',
  'uz-Cyrl': 'Ўзбек',
  ru: 'Русский',
  en: 'English',
};
const empty = () => Object.fromEntries(LOCALES.map((l) => [l, ''])) as Record<Locale, string>;

/** Push kampaniyalar: 4 tilda matn, segment + til/platforma filtri, real auditoriya hajmi, darhol yoki rejalashtirib yuborish. */
export default function NotificationsPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [lang, setLang] = useState<Locale>('uz-Latn');
  const [title, setTitle] = useState(empty);
  const [body, setBody] = useState(empty);
  const [deepLink, setDeepLink] = useState('');
  const [segment, setSegment] = useState<PushAudience['segment']>('all');
  const [platform, setPlatform] = useState<'any' | 'android' | 'ios' | 'web'>('any');
  const [channel, setChannel] = useState<'push' | 'telegram' | 'both'>('push');
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState('');
  const audience: PushAudience = {
    segment,
    locales: [],
    platforms: platform === 'any' ? [] : [platform],
    plans: [],
  };
  const preview = useQuery({
    queryKey: ['push-preview', segment, platform],
    queryFn: () => opsApi().pushPreview(audience),
  });
  const linkOk = !deepLink || /^(zornavo:\/\/|https:\/\/)[\w\-./?=&%#:]+$/.test(deepLink);
  const missing = LOCALES.filter((l) => l !== 'uz-Latn' && (!title[l].trim() || !body[l].trim()));
  const valid =
    title['uz-Latn'].trim().length >= 3 &&
    body['uz-Latn'].trim().length >= 3 &&
    linkOk &&
    (mode === 'now' || (at && Date.parse(at) > Date.now()));
  const submit = async () => {
    try {
      const api = opsApi();
      const c = await api.createPush({
        name: name.trim() || title['uz-Latn'].trim().slice(0, 60),
        title,
        body,
        deepLink: deepLink || null,
        audience,
        channels: channel === 'both' ? ['push', 'telegram'] : [channel],
      });
      await api.schedulePush(c.id, mode === 'now' ? null : at);
      await qc.invalidateQueries({ queryKey: ['res', 'pushCampaigns'] });
      setTitle(empty());
      setBody(empty());
      setAt('');
      setName('');
      setDeepLink('');
      toast.success(mode === 'now' ? t('xOps.push.queued') : t('notifications.scheduled'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const cancel = async (id: string) => {
    try {
      await opsApi().cancelPush(id);
      await qc.invalidateQueries({ queryKey: ['res', 'pushCampaigns'] });
      toast.success(t('xOps.push.cancelled'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const shownTitle = title[lang] || title['uz-Latn'];
  const shownBody = body[lang] || body['uz-Latn'];
  return (
    <>
      <PageHeader title={t('notifications.title')} description={t('notifications.subtitle')} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader title={t('notifications.compose')} />
          <CardBody className="flex flex-col gap-4">
            <Field label={t('xOps.push.campaignName')}>
              <Input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div>
              <Segmented
                size="sm"
                label={t('xOps.push.languages')}
                value={lang}
                onChange={setLang}
                options={LOCALES.map((l) => ({ value: l, label: LANG_LABEL[l] }))}
              />
            </div>
            <Field
              label={`${t('notifications.titleField')} · ${LANG_LABEL[lang]}`}
              hint={`${title[lang].length}/65`}
            >
              <Input
                value={title[lang]}
                maxLength={65}
                onChange={(e) => setTitle({ ...title, [lang]: e.target.value })}
              />
            </Field>
            <Field
              label={`${t('notifications.body')} · ${LANG_LABEL[lang]}`}
              hint={`${body[lang].length}/178`}
            >
              <Textarea
                rows={3}
                value={body[lang]}
                maxLength={178}
                onChange={(e) => setBody({ ...body, [lang]: e.target.value })}
              />
            </Field>
            {missing.length > 0 && title['uz-Latn'] && (
              <p className="text-xs text-amber-300">
                {t('xOps.push.missing', { lang: missing.map((l) => LANG_LABEL[l]).join(', ') })}
              </p>
            )}
            <Field
              label={t('xOps.push.deepLink')}
              hint={t('xOps.push.deepLinkHint')}
              error={linkOk ? undefined : t('validation.url')}
            >
              <Input
                value={deepLink}
                maxLength={255}
                onChange={(e) => setDeepLink(e.target.value.trim())}
              />
            </Field>
            <Field label={t('xOps.push.channels')}>
              <Segmented
                size="sm"
                label={t('xOps.push.channels')}
                value={channel}
                onChange={setChannel}
                options={[
                  { value: 'push', label: t('xOps.push.channelPush') },
                  { value: 'telegram', label: 'Telegram' },
                  { value: 'both', label: t('xOps.push.channelBoth') },
                ]}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t('notifications.segment')}>
                <Select
                  value={segment}
                  onValueChange={(v) => setSegment(v as typeof segment)}
                  options={PUSH_SEGMENTS.map((s) => ({
                    value: s,
                    label: t(`notifications.segments.${s}`),
                  }))}
                />
              </Field>
              <Field label={t('xOps.health.platform')}>
                <Select
                  value={platform}
                  onValueChange={(v) => setPlatform(v as typeof platform)}
                  options={[
                    { value: 'any', label: '—' },
                    { value: 'android', label: 'Android' },
                    { value: 'ios', label: 'iOS' },
                    { value: 'web', label: 'Web' },
                  ]}
                />
              </Field>
              <Field label={t('notifications.sendAt')}>
                <div className="flex flex-col gap-2">
                  <Segmented
                    label={t('notifications.sendAt')}
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: 'now', label: t('notifications.now') },
                      { value: 'later', label: t('notifications.later') },
                    ]}
                  />
                  {mode === 'later' && (
                    <DateTimeInput
                      aria-label={t('notifications.sendAt')}
                      value={at}
                      onChange={setAt}
                      minDate={todayIn()}
                    />
                  )}
                </div>
              </Field>
            </div>
            <div className="flex justify-end">
              <Button disabled={!valid || !can('notifications.send')} onClick={() => void submit()}>
                {mode === 'now' ? (
                  <>
                    <Send /> {t('notifications.send')}
                  </>
                ) : (
                  <>
                    <CalendarClock /> {t('notifications.later')}
                  </>
                )}
              </Button>
            </div>
          </CardBody>
        </Card>
        <div className="flex flex-col gap-4 self-start">
          <Card>
            <CardHeader title={t('notifications.preview')} />
            <CardBody>
              <div className="rounded-[1.75rem] border-4 border-white/10 bg-gradient-to-b from-zinc-800 to-zinc-900 p-3 pt-8">
                <div className="flex gap-2.5 rounded-2xl bg-white/10 p-3 backdrop-blur">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-black">
                    <Bell className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex w-full justify-between gap-2 text-[11px] text-white/60">
                      <span>ZoʻrNavo</span>
                      <span>{t('notifications.now').toLowerCase()}</span>
                    </p>
                    <p className="truncate text-sm font-semibold text-white">
                      {shownTitle || t('notifications.titleField')}
                    </p>
                    <p className="line-clamp-2 text-xs text-white/80">
                      {shownBody || t('notifications.body')}
                    </p>
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('xOps.push.audience')} />
            <CardBody className="flex flex-col gap-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-fg-subtle">{t('xOps.push.audienceSize')}</p>
                  <p className="tabular text-lg font-semibold text-fg">
                    {preview.data ? formatCompact(preview.data.audienceSize, locale) : '…'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-fg-subtle">{t('xOps.push.tokens')}</p>
                  <p className="tabular text-lg font-semibold text-fg">
                    {preview.data ? formatCompact(preview.data.tokens, locale) : '…'}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-fg-subtle">{t('xOps.push.telegram')}</p>
                  <p className="tabular text-lg font-semibold text-fg">
                    {preview.data ? formatCompact(preview.data.telegram, locale) : '…'}
                  </p>
                </div>
              </div>
              {preview.data && (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(preview.data.byLocale).map(([k, v]) => (
                    <Badge key={k}>
                      {LANG_LABEL[k as Locale] ?? k}: {formatCompact(v, locale)}
                    </Badge>
                  ))}
                  {Object.entries(preview.data.byPlatform).map(([k, v]) => (
                    <Badge key={k} tone="info">
                      {k}: {formatCompact(v, locale)}
                    </Badge>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
      <div className="mt-6">
        <ResourceTable
          resource="pushCampaigns"
          label={t('notifications.title')}
          searchText={(c) => `${c.title} ${c.body}`}
          initialSort={{ id: 'at', dir: 'desc' }}
          columns={[
            {
              id: 'title',
              header: t('cols.title'),
              primary: true,
              cell: (c) => (
                <span className="flex flex-col">
                  <span className="font-medium text-fg">{c.title}</span>
                  <span className="text-xs text-fg-subtle">{c.body}</span>
                </span>
              ),
            },
            {
              id: 'seg',
              header: t('notifications.segment'),
              cell: (c) => t(`notifications.segments.${c.segment}`),
            },
            {
              id: 'at',
              header: t('notifications.sendAt'),
              sortValue: (c) => c.sendAt,
              cell: (c) => formatDateTime(c.sendAt, locale),
            },
            {
              id: 'reach',
              header: t('notifications.reach'),
              align: 'right',
              sortValue: (c) => c.reach,
              cell: (c) => formatCompact(c.reach, locale),
              hideOnMobile: true,
            },
            {
              id: 'open',
              header: t('notifications.opened'),
              align: 'right',
              cell: (c) => (c.reach ? formatPercent(c.opened / c.reach, locale, 1) : '—'),
              hideOnMobile: true,
            },
            {
              id: 'status',
              header: t('cols.status'),
              cell: (c) => <StatusBadge status={c.status} />,
            },
          ]}
          rowActions={(c) =>
            can('notifications.send') &&
            c.status === 'scheduled' && (
              <Button size="sm" variant="ghost" onClick={() => void cancel(c.id)}>
                <XCircle /> {t('xOps.push.cancel')}
              </Button>
            )
          }
        />
      </div>
    </>
  );
}
