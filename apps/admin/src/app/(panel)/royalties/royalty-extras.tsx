'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleDollarSign, PauseCircle, Plus, Unlock, XCircle } from 'lucide-react';
import { REVENUE_SOURCES, type RoyaltyRevenueInputView } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DateInput,
  EmptyState,
  Field,
  Input,
  Segmented,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  formatDate,
  formatDateTime,
  formatNumber,
  formatUzs,
  toast,
  useStepUp,
  formatPercent,
  todayIn,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi, type PickOption } from '@/lib/api-ext/gaps';
import { minorToUzs } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { uzsToMinor } from '@/lib/money';
import { useSession } from '@/components/session';
import { EntityPicker } from '@/components/entity-picker';

/** Davr kirimlari: sinxronlangan va qo'lda qo'shilgan (reklama, boshqa daromad, tuzatish). Faqat ochiq davrda qo'shiladi. */
export function RevenueInputsCard({
  periodId,
  inputs,
  locked,
}: {
  periodId: string;
  inputs: RoyaltyRevenueInputView[];
  locked: boolean;
}) {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const empty = {
    source: 'ads' as (typeof REVENUE_SOURCES)[number],
    description: '',
    gross: '',
    fees: '0',
    taxes: '0',
  };
  const [f, setF] = useState(empty);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const gross = uzsToMinor(f.gross);
  const fees = uzsToMinor(f.fees || '0');
  const taxes = uzsToMinor(f.taxes || '0');
  const valid =
    f.description.trim().length >= 2 &&
    gross !== null &&
    fees !== null &&
    taxes !== null &&
    BigInt(gross) > 0n;
  const submit = async () => {
    if (
      !valid ||
      gross === null ||
      fees === null ||
      taxes === null ||
      !(await stepUp('royalties.revenue'))
    )
      return;
    setBusy(true);
    try {
      await gapsApi().addRevenueInput(periodId, {
        source: f.source,
        description: f.description.trim(),
        grossMinor: gross,
        feesMinor: fees,
        taxesMinor: taxes,
      });
      toast.success(t('xGaps.royalty.revenueAdded'));
      setOpen(false);
      setF(empty);
      await qc.invalidateQueries({ queryKey: ['royalty-period'] });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mt-4">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <CircleDollarSign className="size-4 text-fg-subtle" /> {t('xGaps.royalty.revenueTitle')}
          </span>
        }
        description={t('xGaps.royalty.revenueHint')}
        action={
          !locked &&
          can('royalty.calculate') && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              <Plus /> {t('xGaps.royalty.addRevenue')}
            </Button>
          )
        }
      />
      {!inputs.length ? (
        <p className="px-5 pb-5 text-sm text-fg-subtle">{t('xGaps.royalty.noRevenue')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-fg-subtle">
              <tr>
                <th className="px-5 py-2 font-medium">{t('xGaps.royalty.source')}</th>
                <th className="px-3 py-2 font-medium">{t('cols.description')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('xGaps.royalty.gross')}</th>
                <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                  {t('xGaps.royalty.feesTaxes')}
                </th>
                <th className="hidden px-5 py-2 font-medium md:table-cell">{t('cols.date')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular">
              {inputs.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-2.5">
                    <Badge>{t(`xGaps.royalty.sources.${r.source}`)}</Badge>
                  </td>
                  <td className="px-3 py-2.5 text-fg-muted">{r.description ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-fg">
                    {formatUzs(minorToUzs(r.grossMinor), locale)}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right text-fg-muted sm:table-cell">
                    {formatUzs(minorToUzs(r.feesMinor) + minorToUzs(r.taxesMinor), locale)}
                  </td>
                  <td className="hidden px-5 py-2.5 text-fg-subtle md:table-cell">
                    {formatDateTime(r.createdAt, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={open} onOpenChange={(o) => !o && !busy && setOpen(false)}>
        <DialogContent
          title={t('xGaps.royalty.addRevenue')}
          description={t('xGaps.royalty.addRevenueHint')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!valid} loading={busy} onClick={() => void submit()}>
                <Plus /> {t('common.create')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field label={t('xGaps.royalty.source')}>
              <Select
                value={f.source}
                onValueChange={(v) => setF({ ...f, source: v as typeof f.source })}
                options={REVENUE_SOURCES.map((s) => ({
                  value: s,
                  label: t(`xGaps.royalty.sources.${s}`),
                }))}
              />
            </Field>
            <Field label={t('cols.description')}>
              <Input
                value={f.description}
                maxLength={255}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label={t('xGaps.royalty.grossUzs')}
                error={f.gross && gross === null ? t('xGaps.royalty.amountInvalid') : undefined}
              >
                <Input
                  inputMode="decimal"
                  value={f.gross}
                  onChange={(e) => setF({ ...f, gross: e.target.value })}
                />
              </Field>
              <Field
                label={t('xGaps.royalty.feesUzs')}
                error={fees === null ? t('xGaps.royalty.amountInvalid') : undefined}
              >
                <Input
                  inputMode="decimal"
                  value={f.fees}
                  onChange={(e) => setF({ ...f, fees: e.target.value })}
                />
              </Field>
              <Field
                label={t('xGaps.royalty.taxesUzs')}
                error={taxes === null ? t('xGaps.royalty.amountInvalid') : undefined}
              >
                <Input
                  inputMode="decimal"
                  value={f.taxes}
                  onChange={(e) => setF({ ...f, taxes: e.target.value })}
                />
              </Field>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** Royalti hold'lari: nizoli trek daromadi muzlatiladi, keyin chiqariladi yoki bekor (forfeit) qilinadi. */
export function HoldsCard() {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const [status, setStatus] = useState<'open' | 'resolved' | 'all'>('open');
  const q = useQuery({
    queryKey: ['royalty-holds', status],
    queryFn: () => gapsApi().holds(status),
  });
  const [open, setOpen] = useState(false);
  const empty = { track: null as PickOption | null, validFrom: todayIn(), validTo: '', reason: '' };
  const [f, setF] = useState(empty);
  const [resolve, setResolve] = useState<{
    id: string;
    title: string;
    resolution: 'released' | 'forfeited';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const manage = can('royalty.approve');
  const datesOk = !f.validTo || f.validTo >= f.validFrom;
  const valid = !!f.track && f.reason.trim().length >= 3 && datesOk;
  const refresh = () => qc.invalidateQueries({ queryKey: ['royalty-holds'] });
  const create = async () => {
    if (!valid || !f.track || !(await stepUp('royalties.approve'))) return;
    setBusy(true);
    try {
      await gapsApi().createHold({
        trackId: f.track.id,
        validFrom: new Date(`${f.validFrom}T00:00:00Z`).toISOString(),
        validTo: f.validTo ? new Date(`${f.validTo}T23:59:59Z`).toISOString() : null,
        reason: f.reason.trim(),
      });
      toast.success(t('xGaps.royalty.holdCreated'));
      setOpen(false);
      setF(empty);
      await refresh();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const doResolve = async () => {
    if (!resolve || !(await stepUp('royalties.approve'))) return;
    try {
      await gapsApi().resolveHold(resolve.id, resolve.resolution);
      toast.success(
        resolve.resolution === 'released'
          ? t('xGaps.royalty.released')
          : t('xGaps.royalty.forfeited'),
      );
      await refresh();
    } catch (e) {
      toast.error(errorText(e, t));
    }
    setResolve(null);
  };
  return (
    <Card className="mt-4">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <PauseCircle className="size-4 text-fg-subtle" /> {t('xGaps.royalty.holdsTitle')}
          </span>
        }
        description={t('xGaps.royalty.holdsHint')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              size="sm"
              label={t('cols.status')}
              value={status}
              onChange={(v) => setStatus(v as typeof status)}
              options={[
                { value: 'open', label: t('xGaps.royalty.holdOpen') },
                { value: 'resolved', label: t('xGaps.royalty.holdResolved') },
                { value: 'all', label: t('common.all') },
              ]}
            />
            {manage && (
              <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
                <Plus /> {t('xGaps.royalty.addHold')}
              </Button>
            )}
          </div>
        }
      />
      {q.isLoading ? (
        <div className="p-5">
          <Skeleton className="h-24" />
        </div>
      ) : !q.data?.length ? (
        <EmptyState icon={<PauseCircle />} title={t('xGaps.royalty.noHolds')} />
      ) : (
        <ul className="divide-y divide-line text-sm">
          {q.data.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="font-medium text-fg">{h.trackTitle}</span>
                <span className="block text-xs text-fg-subtle">
                  {h.reason} · {formatDate(h.validFrom, locale)} –{' '}
                  {h.validTo ? formatDate(h.validTo, locale) : '∞'}
                </span>
              </span>
              <span className="whitespace-nowrap tabular text-amber-300">
                {formatUzs(minorToUzs(h.heldMinor), locale)}
              </span>
              {h.resolution ? (
                <StatusBadge status={h.resolution === 'released' ? 'approved' : 'rejected'} />
              ) : (
                <Badge tone="warning">{t('xGaps.royalty.holdOpen')}</Badge>
              )}
              {!h.resolution && manage && (
                <span className="flex gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setResolve({ id: h.id, title: h.trackTitle, resolution: 'released' })
                    }
                  >
                    <Unlock /> {t('xGaps.royalty.release')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    onClick={() =>
                      setResolve({ id: h.id, title: h.trackTitle, resolution: 'forfeited' })
                    }
                  >
                    <Ban /> {t('xGaps.royalty.forfeit')}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={(o) => !o && !busy && setOpen(false)}>
        <DialogContent
          title={t('xGaps.royalty.addHold')}
          description={t('xGaps.royalty.addHoldHint')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!valid} loading={busy} onClick={() => void create()}>
                <PauseCircle /> {t('xGaps.royalty.addHold')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field label={t('xGaps.media.track')}>
              <EntityPicker
                kind="track"
                value={f.track}
                onChange={(track) => setF({ ...f, track })}
                search={(s) => gapsApi().searchTracks(s)}
                placeholder={t('xGaps.common.searchTrack')}
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('xGaps.royalty.validFrom')}>
                <DateInput value={f.validFrom} onChange={(v) => setF({ ...f, validFrom: v })} />
              </Field>
              <Field
                label={t('xGaps.royalty.validTo')}
                optionalLabel={t('common.optional')}
                error={!datesOk ? t('xGaps.banners.datesInvalid') : undefined}
              >
                <DateInput
                  value={f.validTo}
                  min={f.validFrom || undefined}
                  onChange={(v) => setF({ ...f, validTo: v })}
                />
              </Field>
            </div>
            <Field
              label={t('xGaps.common.reason')}
              error={
                f.reason && f.reason.trim().length < 3
                  ? t('xGaps.common.reasonMin', { n: 3 })
                  : undefined
              }
            >
              <Textarea
                rows={2}
                maxLength={255}
                value={f.reason}
                onChange={(e) => setF({ ...f, reason: e.target.value })}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!resolve}
        onOpenChange={(o) => !o && setResolve(null)}
        danger={resolve?.resolution === 'forfeited'}
        title={`${resolve?.resolution === 'released' ? t('xGaps.royalty.release') : t('xGaps.royalty.forfeit')}: ${resolve?.title ?? ''}`}
        description={
          resolve?.resolution === 'released'
            ? t('xGaps.royalty.releaseHint')
            : t('xGaps.royalty.forfeitHint')
        }
        confirmLabel={
          resolve?.resolution === 'released'
            ? t('xGaps.royalty.release')
            : t('xGaps.royalty.forfeit')
        }
        cancelLabel={t('common.cancel')}
        onConfirm={() => void doResolve()}
      />
    </Card>
  );
}

/** Ega bo'yicha hisobot (statement): treklar kesimida tinglash va summa (GET /admin/royalties/statements/:id). */
export function StatementDialog({
  statementId,
  onClose,
}: {
  statementId: string | null;
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const q = useQuery({
    queryKey: ['royalty-statement', statementId],
    queryFn: () => gapsApi().statement(statementId!),
    enabled: !!statementId,
  });
  const s = q.data;
  return (
    <Dialog open={!!statementId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-3xl"
        title={s ? s.holderName : t('xGaps.royalty.statement')}
        description={
          s
            ? `${t(`xRoyalty.holderTypes.${s.holderType}`)} · ${t('xGaps.royalty.statement')}`
            : undefined
        }
        closeLabel={t('common.close')}
      >
        {!s ? (
          <Skeleton className="h-48" />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <p className="text-xs text-fg-subtle">{t('xRoyalty.plays')}</p>
                <p className="tabular text-fg">{formatNumber(s.countedPlays, locale)}</p>
              </div>
              <div>
                <p className="text-xs text-fg-subtle">{t('xRoyalty.held')}</p>
                <p className="tabular text-amber-300">{formatNumber(s.heldPlays, locale)}</p>
              </div>
              <div>
                <p className="text-xs text-fg-subtle">{t('xRoyalty.share')}</p>
                <p className="tabular text-fg">
                  {formatPercent(s.sharePpm / 1_000_000, locale, 2)}
                </p>
                <p className="text-xs text-fg-subtle">
                  {t('xShare.column')}: {s.platformShareBps / 100}%
                </p>
              </div>
              <div>
                <p className="text-xs text-fg-subtle">{t('xRoyalty.amount')}</p>
                <p className="tabular font-semibold text-fg">
                  {formatUzs(minorToUzs(s.amountMinor), locale)}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-fg-subtle">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t('cols.title')}</th>
                    <th className="px-3 py-2 text-right font-medium">
                      {t('xGaps.royalty.splitShare')}
                    </th>
                    <th className="px-3 py-2 text-right font-medium">{t('xRoyalty.plays')}</th>
                    <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                      {t('xGaps.royalty.premiumPlays')}
                    </th>
                    <th className="px-4 py-2 text-right font-medium">{t('xRoyalty.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line tabular">
                  {s.lines.map((l) => (
                    <tr key={`${l.trackId}-${l.splitId ?? ''}`}>
                      <td className="px-4 py-2.5 text-fg">{l.trackTitle}</td>
                      <td className="px-3 py-2.5 text-right text-fg-muted">
                        {formatPercent(l.shareBps / 10_000, locale, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatNumber(l.countedPlays, locale)}
                        {l.heldPlays ? (
                          <span className="block text-xs text-amber-300">
                            {t('xRoyalty.held')}: {formatNumber(l.heldPlays, locale)}
                          </span>
                        ) : null}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right text-fg-muted sm:table-cell">
                        {formatNumber(l.premiumPlays, locale)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {formatUzs(minorToUzs(l.amountMinor), locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** To'lov paketidan bank qaytargan to'lovlarni "muvaffaqiyatsiz" deb belgilash (mablag' egasi balansiga qaytadi). */
export function MarkFailedDialog({
  batchId,
  onClose,
  onDone,
}: {
  batchId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useT();
  const stepUp = useStepUp();
  const ids = useQuery({
    queryKey: ['payout-batch-ids', batchId],
    queryFn: () => gapsApi().payoutBatchIds(batchId!),
    enabled: !!batchId,
    gcTime: 0,
  });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const n = ids.data?.length ?? 0;
  const submit = async () => {
    if (!batchId || !n || reason.trim().length < 3 || !(await stepUp('payouts.export'))) return;
    setBusy(true);
    try {
      await gapsApi().markPayoutsFailed(batchId, ids.data!, reason.trim());
      toast.success(t('xGaps.royalty.markedFailed', { n }));
      setReason('');
      onDone();
      onClose();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!batchId} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={t('xGaps.royalty.markFailed')}
        description={t('xGaps.royalty.markFailedHint')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={!n || reason.trim().length < 3}
              loading={busy}
              onClick={() => void submit()}
            >
              <XCircle /> {t('xGaps.royalty.markFailedN', { n })}
            </Button>
          </>
        }
      >
        {ids.isLoading ? (
          <Skeleton className="h-16" />
        ) : !n ? (
          <p className="text-sm text-fg-subtle">{t('xGaps.royalty.nothingToFail')}</p>
        ) : (
          <Field
            label={t('xGaps.common.reason')}
            error={
              reason && reason.trim().length < 3 ? t('xGaps.common.reasonMin', { n: 3 }) : undefined
            }
          >
            <Textarea
              rows={2}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        )}
      </DialogContent>
    </Dialog>
  );
}
