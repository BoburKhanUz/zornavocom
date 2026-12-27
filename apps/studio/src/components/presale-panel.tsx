'use client';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Copy, Send, Sparkles, XCircle } from 'lucide-react';
import type {
  PresaleSalesDashboard,
  PresaleStatus,
  PresaleStudioView,
  ReleaseDetail,
} from '@zornavo/shared';
import {
  Badge,
  BarList,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DefinitionList,
  Field,
  Input,
  KpiCard,
  Select,
  SimpleBarChart,
  Skeleton,
  Switch,
  Textarea,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatUzs,
  toast,
  DateTimeInput,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage } from '@/lib/api';
import {
  PRESALE_ELIGIBLE_RELEASE,
  getPresaleApi,
  listenerWebOrigin,
  presaleFormState,
  validatePresaleForm,
} from '@/lib/presale-api';

const TONES: Record<
  PresaleStatus,
  'neutral' | 'warning' | 'success' | 'danger' | 'info' | 'purple'
> = {
  draft: 'neutral',
  pending_review: 'warning',
  approved: 'info',
  rejected: 'danger',
  live: 'success',
  ended: 'neutral',
  cancelled: 'neutral',
};

export function PresaleStatusBadge({ status }: { status: PresaleStatus }) {
  const { t } = useT();
  return (
    <Badge tone={TONES[status]} dot>
      {t(`presale.status.${status}`)}
    </Badge>
  );
}

/** Reliz sahifasidagi "Erta tinglash" yorlig'i: muharrir (qoralama/rad etilgan), holat va sotuvlar dashboardi. */
export function PresalePanel({ release, canEdit }: { release: ReleaseDetail; canEdit: boolean }) {
  const { t } = useT();
  const api = getPresaleApi();
  const cfg = useQuery({
    queryKey: ['presale', 'config'],
    queryFn: () => api.config(),
    staleTime: 5 * 60_000,
  });
  const q = useQuery({
    queryKey: ['presale', 'album', release.id],
    queryFn: () => api.byAlbum(release.id),
  });
  const [creating, setCreating] = useState(false);

  if (cfg.isLoading || q.isLoading) return <Skeleton className="h-72 rounded-xl" />;
  const c = cfg.data;
  const p = q.data ?? null;
  if (!c) return null;
  const eligible = (PRESALE_ELIGIBLE_RELEASE as readonly string[]).includes(release.status);

  if (!p && !creating) {
    return (
      <Card>
        <CardBody className="flex flex-col items-start gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <h2 className="text-lg font-semibold">{t('presale.introTitle')}</h2>
          <p className="max-w-2xl text-sm text-fg-muted">
            {t('presale.introBody', { percent: c.commissionPercent })}
          </p>
          {!c.enabled ? (
            <Callout tone="info">{t('presale.disabled')}</Callout>
          ) : !eligible ? (
            <Callout tone="info">{t('presale.notEligible')}</Callout>
          ) : (
            canEdit && <Button onClick={() => setCreating(true)}>{t('presale.enable')}</Button>
          )}
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {p && <PresaleStatusCard presale={p} canEdit={canEdit} />}
      {(!p || p.editable) && canEdit && <PresaleEditor release={release} presale={p} />}
      {p &&
        (p.status === 'live' ||
          p.status === 'ended' ||
          p.status === 'approved' ||
          p.status === 'cancelled') && <PresaleDashboard presale={p} />}
    </div>
  );
}

function PresaleStatusCard({
  presale: p,
  canEdit,
}: {
  presale: PresaleStudioView;
  canEdit: boolean;
}) {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const link = useMemo(
    () =>
      typeof window === 'undefined'
        ? ''
        : `${listenerWebOrigin(location.host, location.protocol)}/presale/${p.id}`,
    [p.id],
  );
  const cancel = useMutation({
    mutationFn: () => getPresaleApi().cancel(p.id, reason.trim()),
    onSuccess: (v) => {
      qc.setQueryData(['presale', 'album', v.albumId], v);
      void qc.invalidateQueries({ queryKey: ['presale', 'list'] });
      toast.success(t('presale.cancelled'));
      setCancelOpen(false);
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const shareable = p.status === 'live' || p.status === 'approved';
  return (
    <Card>
      <CardHeader title={t('presale.title')} action={<PresaleStatusBadge status={p.status} />} />
      <CardBody className="flex flex-col gap-4">
        <p className="text-sm text-fg-muted">{t(`presale.statusHelp.${p.status}`)}</p>
        {p.status === 'rejected' && p.rejectionReason && (
          <Callout tone="danger" icon={<AlertTriangle />} title={t('presale.rejectedReason')}>
            <p className="whitespace-pre-line">{p.rejectionReason}</p>
          </Callout>
        )}
        {p.status === 'cancelled' && p.cancelReason && (
          <Callout tone="warning" title={t('presale.cancelReasonLabel')}>
            <p className="whitespace-pre-line">{p.cancelReason}</p>
          </Callout>
        )}
        <DefinitionList
          items={[
            { label: t('presale.colPrice'), value: formatUzs(p.priceUzs, locale) },
            { label: t('presale.startsAt'), value: formatDateTime(p.startsAt, locale) },
            { label: t('presale.premiereAt'), value: formatDateTime(p.premiereAt, locale) },
            ...(p.labelName
              ? [
                  {
                    label: t('presale.colLabel'),
                    value: `${p.labelName} · ${t(`presale.labelApproval.${p.labelApproval}`)}`,
                  },
                ]
              : []),
            {
              label: t('presale.previewTrack'),
              value: p.previewReady ? t('presale.previewReady') : t('presale.previewPending'),
            },
          ]}
        />
        {shareable && link && (
          <Field label={t('presale.shareLink')}>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(link)
                    .then(() => toast.success(t('presale.copied')))
                }
                aria-label={t('presale.copy')}
              >
                <Copy /> {t('presale.copy')}
              </Button>
            </div>
          </Field>
        )}
        {canEdit &&
          (p.status === 'live' || p.status === 'approved' || p.status === 'pending_review') && (
            <div>
              <Button variant="ghost" onClick={() => setCancelOpen(true)}>
                <XCircle /> {t('presale.cancel')}
              </Button>
            </div>
          )}
      </CardBody>
      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={t('presale.cancelTitle')}
        description={t('presale.cancelBody')}
        confirmLabel={t('presale.cancel')}
        cancelLabel={t('common.cancel')}
        loading={cancel.isPending}
        onConfirm={() => (reason.trim().length >= 3 ? cancel.mutateAsync() : undefined)}
      >
        <Field label={t('presale.cancelReason')}>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={1000}
            rows={3}
          />
        </Field>
      </ConfirmDialog>
    </Card>
  );
}

function PresaleEditor({
  release,
  presale,
}: {
  release: ReleaseDetail;
  presale: PresaleStudioView | null;
}) {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const api = getPresaleApi();
  const cfg = useQuery({
    queryKey: ['presale', 'config'],
    queryFn: () => api.config(),
    staleTime: 5 * 60_000,
  });
  const c = cfg.data!;
  const defaults = useMemo(() => {
    const now = Date.now();
    const start = new Date(Math.ceil((now + 3_600_000) / 3_600_000) * 3_600_000);
    const premiere = new Date(start.getTime() + Math.max(c.windowMinDays, 7) * 86_400_000);
    return { startsAt: start.toISOString(), premiereAt: premiere.toISOString() };
  }, [c.windowMinDays]);
  const [price, setPrice] = useState(String(presale?.priceUzs ?? c.priceDefaultUzs));
  const [payMore, setPayMore] = useState(presale?.allowPayMore ?? true);
  const [startsAt, setStartsAt] = useState(presale?.startsAt ?? defaults.startsAt);
  const [premiereAt, setPremiereAt] = useState(presale?.premiereAt ?? defaults.premiereAt);
  const [previewTrackId, setPreviewTrackId] = useState<string>(presale?.previewTrackId ?? '');
  const [rights, setRights] = useState(presale?.rightsWarrantyAccepted ?? false);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (presale) setRights(presale.rightsWarrantyAccepted);
  }, [presale]);

  const priceUzs = Number(price.replace(/\D/g, ''));
  const errors = validatePresaleForm({ priceUzs, startsAt, premiereAt, rights }, c);
  // Narx chegaradan tashqarida bo'lsa — darhol (yozish paytida) ko'rsatiladi va saqlash/yuborish bloklanadi;
  // qolgan xatolar birinchi yuborishdan keyin.
  const [priceTouched, setPriceTouched] = useState(false);
  const { visible: show, blocked: priceInvalid } = presaleFormState(errors, {
    submitted: touched,
    priceTouched,
    priceText: price,
  });
  const body = {
    priceUzs,
    allowPayMore: payMore,
    startsAt,
    premiereAt,
    previewTrackId: previewTrackId || null,
    rightsWarrantyAccepted: rights,
  };
  const onSaved = (v: PresaleStudioView) => {
    qc.setQueryData(['presale', 'album', release.id], v);
    void qc.invalidateQueries({ queryKey: ['presale', 'list'] });
  };
  const save = useMutation({
    mutationFn: () =>
      presale ? api.update(presale.id, body) : api.create({ albumId: release.id, ...body }),
    onSuccess: (v) => {
      onSaved(v);
      toast.success(t('presale.saved'));
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const submit = useMutation({
    mutationFn: async () => {
      const saved = presale
        ? await api.update(presale.id, body)
        : await api.create({ albumId: release.id, ...body });
      return api.submit(saved.id);
    },
    onSuccess: (v) => {
      onSaved(v);
      toast.success(t('presale.submitted'));
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const trySubmit = () => {
    setTouched(true);
    if (!errors.length) submit.mutate();
  };
  const range = {
    min: formatNumber(c.priceMinUzs, locale),
    max: formatNumber(c.priceMaxUzs, locale),
  };
  const windowVars = { min: c.windowMinDays, max: c.windowMaxDays };
  const labelName = release.publisherLabel?.name;

  return (
    <Card>
      <CardHeader
        title={t('presale.title')}
        description={t('presale.introBody', { percent: c.commissionPercent })}
      />
      <CardBody className="grid gap-5 md:grid-cols-2">
        <Field
          label={t('presale.price')}
          hint={t('presale.priceHint', range)}
          error={show('price') ? t('presale.priceError', range) : undefined}
        >
          <Input
            inputMode="numeric"
            value={price}
            onChange={(e) => {
              setPrice(e.target.value.replace(/[^\d\s]/g, '').slice(0, 9));
              setPriceTouched(true);
            }}
            onBlur={() => setPriceTouched(true)}
          />
        </Field>
        <label className="flex items-start justify-between gap-3 rounded-lg border border-line p-3 text-sm">
          <span>
            {t('presale.payMore')}
            <span className="block text-xs text-fg-subtle">{t('presale.payMoreHint')}</span>
          </span>
          <Switch
            checked={payMore}
            onCheckedChange={setPayMore}
            aria-label={t('presale.payMore')}
          />
        </label>
        <Field
          label={t('presale.startsAt')}
          error={show('startsAt') ? t('presale.startsError') : undefined}
        >
          <DateTimeInput value={startsAt} onChange={setStartsAt} />
        </Field>
        <Field
          label={t('presale.premiereAt')}
          hint={t('presale.windowHint', windowVars)}
          error={
            show('premiereAt') || show('window') ? t('presale.windowError', windowVars) : undefined
          }
        >
          <DateTimeInput value={premiereAt} onChange={setPremiereAt} />
        </Field>
        <Field
          label={t('presale.previewTrack')}
          hint={t('presale.previewHint', { seconds: c.previewSeconds })}
        >
          <Select
            value={previewTrackId || 'auto'}
            onValueChange={(v) => setPreviewTrackId(v === 'auto' ? '' : v)}
            options={[
              { value: 'auto', label: t('presale.previewTrackAuto') },
              ...release.tracks
                .filter((tr) => tr.id)
                .map((tr) => ({ value: tr.id, label: tr.title })),
            ]}
          />
        </Field>
        <div className="md:col-span-2 flex flex-col gap-3">
          <label className="flex items-start gap-3 text-sm">
            <Checkbox
              checked={rights}
              onCheckedChange={(v) => setRights(v === true)}
              className="mt-0.5"
              aria-invalid={show('rights') || undefined}
            />
            <span>
              {t('presale.rights')}
              {show('rights') && (
                <span className="block text-xs text-danger">{t('presale.rightsError')}</span>
              )}
            </span>
          </label>
          {labelName && (
            <Callout tone="info">{t('presale.labelNote', { label: labelName })}</Callout>
          )}
          <p className="text-xs text-fg-subtle">{t('presale.submitHint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={save.isPending}
              disabled={submit.isPending || priceInvalid}
              onClick={() => {
                setPriceTouched(true);
                if (!priceInvalid) save.mutate();
              }}
            >
              {t('presale.saveDraft')}
            </Button>
            <Button
              loading={submit.isPending}
              disabled={save.isPending || priceInvalid}
              onClick={trySubmit}
            >
              <Send /> {t('presale.submit')}
            </Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

export function PresaleDashboard({ presale }: { presale: PresaleStudioView }) {
  const { t, locale } = useT();
  const q = useQuery({
    queryKey: ['presale', 'dashboard', presale.id],
    queryFn: () => getPresaleApi().dashboard(presale.id),
    refetchInterval: presale.status === 'live' ? 60_000 : false,
  });
  const d: PresaleSalesDashboard | undefined = q.data;
  const uzs = (v: number) => formatUzs(v, locale);
  return (
    <Card>
      <CardHeader title={t('presale.dashboard.title')} />
      <CardBody className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard
            label={t('presale.dashboard.sales')}
            value={d?.salesCount ?? 0}
            loading={q.isLoading}
          />
          <KpiCard
            label={t('presale.dashboard.gross')}
            value={d?.grossUzs ?? 0}
            format={uzs}
            loading={q.isLoading}
          />
          <KpiCard
            label={t('presale.dashboard.net')}
            value={d?.netUzs ?? 0}
            format={uzs}
            loading={q.isLoading}
          />
          <KpiCard
            label={t('presale.dashboard.conversion')}
            value={d?.conversion ?? 0}
            format={(v) => formatPercent(v, locale)}
            loading={q.isLoading}
            hint={
              d
                ? `${t('presale.dashboard.previewListeners')}: ${formatNumber(d.previewListeners, locale)}`
                : undefined
            }
          />
        </div>
        {d && d.salesCount === 0 ? (
          <p className="text-sm text-fg-muted">{t('presale.dashboard.empty')}</p>
        ) : d ? (
          <>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div>
                <h3 className="mb-2 text-sm font-semibold">{t('presale.dashboard.daily')}</h3>
                <SimpleBarChart
                  data={d.daily.map((x) => ({
                    date: formatDate(x.date, locale, { day: 'numeric', month: 'short' }),
                    count: x.count,
                  }))}
                  xKey="date"
                  yKey="count"
                  label={t('presale.dashboard.daily')}
                  height={220}
                />
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">{t('presale.dashboard.byProvider')}</h3>
                <BarList
                  items={d.byProvider.map((x) => ({
                    label: t(`presale.providers.${x.provider}`),
                    value: x.count,
                  }))}
                />
              </div>
            </div>
            <div className="grid gap-5 md:grid-cols-2">
              <DefinitionList
                items={[
                  { label: t('presale.dashboard.commission'), value: uzs(d.commissionUzs) },
                  { label: t('presale.dashboard.storeFee'), value: uzs(d.storeFeeUzs) },
                  {
                    label: t('presale.dashboard.refunds'),
                    value: `${formatNumber(d.refundedCount, locale)} · ${uzs(d.refundedUzs)}`,
                  },
                  {
                    label: t('presale.dashboard.payMoreShare'),
                    value: formatPercent(d.payMoreShare, locale),
                  },
                  { label: t('presale.dashboard.avgCheck'), value: uzs(d.avgCheckUzs) },
                  {
                    label: t('presale.dashboard.reminders'),
                    value: formatNumber(d.reminderSubscribers, locale),
                  },
                ]}
              />
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold">{t('presale.dashboard.payoutTitle')}</h3>
                <DefinitionList
                  items={[
                    {
                      label: t('presale.dashboard.held', { days: d.payout.holdDays }),
                      value: uzs(d.payout.heldUzs),
                    },
                    { label: t('presale.dashboard.available'), value: uzs(d.payout.availableUzs) },
                    { label: t('presale.dashboard.paid'), value: uzs(d.payout.paidUzs) },
                  ]}
                />
                {d.payout.nextReleaseAt && (
                  <p className="text-xs text-fg-subtle">
                    {t('presale.dashboard.nextRelease', {
                      date: formatDate(d.payout.nextReleaseAt, locale),
                    })}
                  </p>
                )}
                <p className="text-xs text-fg-subtle">{t('presale.dashboard.payoutNote')}</p>
                <p className="text-xs text-fg-subtle">
                  {t('presale.dashboard.payoutStoreHint', {
                    apple: d.payout.holdDaysApple,
                    google: d.payout.holdDaysGoogle,
                  })}
                </p>
                {d.topSupporters.length > 0 && (
                  <>
                    <h3 className="mt-2 text-sm font-semibold">{t('presale.dashboard.top')}</h3>
                    <ul className="flex flex-col gap-1 text-sm">
                      {d.topSupporters.map((s) => (
                        <li key={s.supporterNumber} className="flex justify-between">
                          <span>
                            {t('presale.dashboard.supporter', {
                              number: s.supporterNumber,
                              name: s.displayName,
                            })}
                          </span>
                          <span className="tabular-nums text-fg-muted">{uzs(s.amountUzs)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}
