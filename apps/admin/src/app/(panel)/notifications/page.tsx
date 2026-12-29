'use client';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarClock, Copy, Save, Send, XCircle } from 'lucide-react';
import { LOCALES, PUSH_SEGMENTS, type CampaignChannel, type Locale } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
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
import { fullLocalized, pushAudience, pushChannel, type PushChannel } from '@/lib/edit-forms';
import { EditButton } from '@/components/edit-form';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';

const LANG_LABEL: Record<Locale, string> = {
  'uz-Latn': 'Oʻzbek',
  'uz-Cyrl': 'Ўзбек',
  ru: 'Русский',
  en: 'English',
};
const NO_FILTERS: PushAudience = { segment: 'all', locales: [], platforms: [], plans: [] };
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
  const [platform, setPlatform] = useState<string>('any');
  const [channel, setChannel] = useState<PushChannel>('push');
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState('');
  /** Tahrirlanayotgan qoralama (`edit`) yoki nusxasi olingan kampaniya (`copy`). */
  const [source, setSource] = useState<{ id: string; kind: 'edit' | 'copy'; name: string } | null>(
    null,
  );
  const [base, setBase] = useState<PushAudience>(NO_FILTERS);
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const composer = useRef<HTMLDivElement>(null);
  const audience = pushAudience(base, segment, platform);
  const extraFilters = [
    ...base.locales.map((l) => LANG_LABEL[l as Locale] ?? l),
    ...base.plans.map((p) => t(`plans.names.${p as 'duo'}`)),
  ];
  const preview = useQuery({
    queryKey: ['push-preview', audience],
    queryFn: () => opsApi().pushPreview(audience),
  });
  const linkOk = !deepLink || /^(zornavo:\/\/|https:\/\/)[\w\-./?=&%#:]+$/.test(deepLink);
  const missing = LOCALES.filter((l) => l !== 'uz-Latn' && (!title[l].trim() || !body[l].trim()));
  const textOk =
    title['uz-Latn'].trim().length >= 3 && body['uz-Latn'].trim().length >= 3 && linkOk;
  const valid = textOk && (mode === 'now' || (!!at && Date.parse(at) > Date.now()));
  const clear = () => {
    setSource(null);
    setBase(NO_FILTERS);
    setName('');
    setTitle(empty());
    setBody(empty());
    setDeepLink('');
    setSegment('all');
    setPlatform('any');
    setChannel('push');
    setMode('now');
    setAt('');
  };
  /** Qoralama — tahrirga, qolganlari — yangi xabarga nusxa (server yuborilgan/rejalashtirilganini o'zgartirmaydi). */
  const load = async (id: string) => {
    try {
      const d = await opsApi().getPush(id);
      const kind = d.status === 'draft' ? 'edit' : 'copy';
      setSource({ id, kind, name: d.name || (d.title['uz-Latn'] ?? '') });
      setBase(d.audience);
      setName(d.name);
      setTitle(fullLocalized(d.title));
      setBody(fullLocalized(d.body));
      setDeepLink(d.deepLink ?? '');
      setSegment(d.audience.segment);
      setPlatform(d.audience.platforms.length > 1 ? 'keep' : (d.audience.platforms[0] ?? 'any'));
      setChannel(pushChannel(d.channels));
      setLang('uz-Latn');
      // Rejalashtirilgan kampaniya nusxasi bexosdan darhol yuborilmasin.
      const future = d.scheduledAt && Date.parse(d.scheduledAt) > Date.now() ? d.scheduledAt : '';
      setMode(kind === 'copy' && d.status === 'scheduled' ? 'later' : 'now');
      setAt(future);
      composer.current?.scrollIntoView({ block: 'start' });
      composer.current?.focus({ preventScroll: true });
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const submit = async (what: 'draft' | 'send') => {
    setBusy(what);
    try {
      const api = opsApi();
      const payload = {
        name: name.trim() || title['uz-Latn'].trim().slice(0, 60),
        title,
        body,
        deepLink: deepLink || null,
        audience,
        channels: (channel === 'both' ? ['push', 'telegram'] : [channel]) as CampaignChannel[],
      };
      const c =
        source?.kind === 'edit'
          ? await api.updatePush(source.id, payload)
          : await api.createPush(payload);
      if (what === 'send') {
        // Rejalashtirish xato bersa, qayta urinish yangi nusxa yaratmasin — shu qoralama tahrirda qoladi.
        setSource({ id: c.id, kind: 'edit', name: payload.name });
        await api.schedulePush(c.id, mode === 'now' ? null : at);
      }
      clear();
      toast.success(
        what === 'draft'
          ? t('xEdit.push.draftSaved')
          : mode === 'now'
            ? t('xOps.push.queued')
            : t('notifications.scheduled'),
      );
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
      await qc.invalidateQueries({ queryKey: ['res', 'pushCampaigns'] });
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
          <div ref={composer} tabIndex={-1} className="scroll-mt-24 focus:outline-none" />
          <CardHeader
            title={t(source?.kind === 'edit' ? 'xEdit.push.edit' : 'notifications.compose')}
          />
          <CardBody className="flex flex-col gap-4">
            {source && (
              <Callout tone="info">
                {t(source.kind === 'edit' ? 'xEdit.push.editing' : 'xEdit.push.copied', {
                  name: source.name,
                })}
              </Callout>
            )}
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
                  onValueChange={setPlatform}
                  options={[
                    ...(base.platforms.length > 1
                      ? [{ value: 'keep', label: base.platforms.join(', ') }]
                      : []),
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
            {extraFilters.length > 0 && (
              <p className="text-xs text-fg-subtle">
                {t('xEdit.push.filters', { list: extraFilters.join(', ') })}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {source && (
                <Button variant="ghost" disabled={busy !== null} onClick={clear}>
                  {t('common.cancel')}
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={!textOk || !can('notifications.send') || busy !== null}
                loading={busy === 'draft'}
                onClick={() => void submit('draft')}
              >
                <Save /> {t('xEdit.push.saveDraft')}
              </Button>
              <Button
                disabled={!valid || !can('notifications.send') || busy !== null}
                loading={busy === 'send'}
                onClick={() => void submit('send')}
              >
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
            can('notifications.send') && (
              <>
                {c.status === 'draft' ? (
                  <EditButton name={c.title} onClick={() => void load(c.id)} />
                ) : (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={t('xEdit.push.copy')}
                    aria-label={`${t('xEdit.push.copy')}: ${c.title}`}
                    onClick={() => void load(c.id)}
                  >
                    <Copy />
                  </Button>
                )}
                {c.status === 'scheduled' && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={t('xOps.push.cancel')}
                    aria-label={`${t('xOps.push.cancel')}: ${c.title}`}
                    onClick={() => void cancel(c.id)}
                  >
                    <XCircle />
                  </Button>
                )}
              </>
            )
          }
        />
      </div>
    </>
  );
}
