'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FolderPlus,
  Lock,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  KpiCard,
  PageHeader,
  Select,
  Skeleton,
  Stepper,
  StatusBadge,
  formatCompact,
  formatDateTime,
  formatNumber,
  formatUzs,
  toast,
  formatPercent,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { minorToUzs, opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { ROYALTY_UI_STAGES, royaltyStatusLabel, royaltyUiStage } from '@/lib/royalty';
import { useSession } from '@/components/session';
import { PayoutAccountsCard } from './payout-accounts-card';
import { HoldsCard, MarkFailedDialog, RevenueInputsCard, StatementDialog } from './royalty-extras';

const prevMonth = () => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

/**
 * Royalti (real API): davr ochish → kirimlarni sinxronlash → hisob (preview: egalar va treklar) → tekshirish →
 * to'rt ko'z tasdiq (boshqa admin) → ledger → to'lov paketi (to'rt ko'z) → CSV → to'landi → davrni yopish.
 */
export function RealRoyalties() {
  const { t, locale } = useT();
  const { me, can } = useSession();
  const qc = useQueryClient();
  const periods = useResource('royalties');
  const approvals = useResource('approvals');
  const [selected, setSelected] = useState<string | null>(null);
  const [month, setMonth] = useState(prevMonth);
  const [busy, setBusy] = useState<string | null>(null);
  const [statement, setStatement] = useState<string | null>(null);
  const [failBatch, setFailBatch] = useState<string | null>(null);
  useEffect(() => {
    if (!selected && periods.data?.[0]) setSelected(periods.data[0].id);
  }, [periods.data, selected]);
  const detail = useQuery({
    queryKey: ['royalty-period', selected],
    queryFn: () => opsApi().period(selected!),
    enabled: !!selected,
  });
  const run =
    detail.data?.runs.find((r) => r.id === detail.data?.approvedRunId) ?? detail.data?.runs[0];
  const runDetail = useQuery({
    queryKey: ['royalty-run', run?.id],
    queryFn: () => opsApi().run(run!.id),
    enabled: !!run && run.status !== 'running' && run.status !== 'failed',
  });
  const batches = useQuery({
    queryKey: ['payout-batches'],
    queryFn: () => opsApi().payoutBatches(),
    enabled: can('payouts.execute'),
  });
  const pendingId = detail.data?.pendingApprovalId ?? null;
  const pending = approvals.data?.find((a) => a.id === pendingId);
  const own = !!pending && pending.requestedBy === me.id;

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['res', 'royalties'] }),
      qc.invalidateQueries({ queryKey: ['res', 'approvals'] }),
      qc.invalidateQueries({ queryKey: ['royalty-period'] }),
      qc.invalidateQueries({ queryKey: ['royalty-run'] }),
      qc.invalidateQueries({ queryKey: ['payout-batches'] }),
    ]);
  };
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      await refresh();
      toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };

  // Kirimlar o'zgargan bo'lsa (yangi to'lov/tinglash) — qayta hisoblash kerak; natija mos kelmasa — jiddiy ogohlantirish.
  const verify = async (runId: string) => {
    setBusy('verify');
    try {
      const r = await opsApi().verifyRun(runId);
      if (r.inputsMatch && r.resultMatch) toast.success(t('xRoyalty.verified'));
      else if (!r.inputsMatch) toast.warning(t('xRoyalty.inputsChanged'));
      else toast.error(t('xRoyalty.resultMismatch'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const status = detail.data?.status ?? 'open';
  const stage = ROYALTY_UI_STAGES.indexOf(royaltyUiStage(status, !!pendingId));
  const locked = status === 'approved' || status === 'closed';
  const runReady = run?.status === 'completed';
  return (
    <>
      <PageHeader
        title={t('royalties.title')}
        description={t('royalties.subtitle')}
        actions={
          can('royalty.calculate') && (
            <div className="flex items-end gap-2">
              <Field label={t('xRoyalty.month')} className="w-36">
                <Input
                  type="month"
                  value={month}
                  max={prevMonth()}
                  onChange={(e) => setMonth(e.target.value)}
                  aria-label={t('xRoyalty.month')}
                />
              </Field>
              <Button
                variant="secondary"
                disabled={!/^\d{4}-\d{2}$/.test(month) || busy !== null}
                onClick={() =>
                  void act(
                    'open',
                    async () => setSelected((await opsApi().openPeriod(month)).id),
                    t('xRoyalty.opened'),
                  )
                }
              >
                <FolderPlus /> {t('xRoyalty.openPeriod')}
              </Button>
            </div>
          )
        }
      />
      {periods.data && !periods.data.length ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-fg-muted">
            {t('xRoyalty.noPeriod')}
          </CardBody>
        </Card>
      ) : !detail.data ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : (
        <>
          <Card className="mb-4">
            <CardHeader
              title={
                <span className="flex flex-wrap items-center gap-3">
                  <Select
                    size="sm"
                    value={selected ?? ''}
                    onValueChange={setSelected}
                    aria-label={t('cols.period')}
                    options={(periods.data ?? []).map((p) => ({ value: p.id, label: p.period }))}
                  />
                  {run && (
                    <span className="text-xs font-normal text-fg-subtle">
                      {t('xRoyalty.runNumber', { n: run.runNumber })} ·{' '}
                      <span className="font-mono">{run.inputsHash.slice(0, 12)}</span>
                    </span>
                  )}
                </span>
              }
              action={<StatusBadge status={royaltyStatusLabel(status, !!pendingId)} />}
            />
            <CardBody className="flex flex-col gap-5">
              <Stepper
                steps={ROYALTY_UI_STAGES.map((s) => ({ id: s, label: t(`status.${s}`) }))}
                current={stage}
                completed={new Set(ROYALTY_UI_STAGES.map((_, i) => i).filter((i) => i < stage))}
              />
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  label={t('xRoyalty.net')}
                  value={minorToUzs(run?.netRevenueMinor)}
                  format={(v) => formatUzs(v, locale)}
                />
                <KpiCard
                  label={t('royalties.pool')}
                  value={minorToUzs(run?.poolMinor)}
                  format={(v) => formatUzs(v, locale)}
                  hint={
                    run
                      ? `${t('royalties.platformShare')}: ${formatPercent(
                          run.netRevenueMinor === '0'
                            ? run.config.platformShareBps / 10_000
                            : minorToUzs(run.platformShareMinor) / minorToUzs(run.netRevenueMinor),
                          locale,
                          1,
                        )}`
                      : undefined
                  }
                />
                <KpiCard
                  label={t('cols.streams')}
                  value={run ? run.totalCountedPlays + run.totalHeldPlays : 0}
                  format={(v) => formatCompact(v, locale)}
                  hint={
                    run && run.totalHeldPlays
                      ? `${t('xRoyalty.held')}: ${formatNumber(run.totalHeldPlays, locale)}`
                      : undefined
                  }
                />
                <KpiCard
                  label={t('xRoyalty.statements')}
                  value={run?.statementCount ?? 0}
                  format={(v) => formatNumber(v, locale)}
                />
              </div>
              <div className="flex flex-col gap-3 border-t border-line pt-4 lg:flex-row lg:items-center">
                <p className="flex-1 text-sm text-fg-muted" role="status">
                  {pending ? (
                    own ? (
                      t('royalties.ownRequest')
                    ) : (
                      t('royalties.approvalNeeded')
                    )
                  ) : locked ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300">
                      <CheckCircle2 className="size-4" /> {t('royalties.approved')}
                    </span>
                  ) : run?.status === 'failed' ? (
                    <span className="text-red-300">{run.errorMessage}</span>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2">
                  {!locked && can('royalty.calculate') && (
                    <Button
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() =>
                        void act(
                          'sync',
                          () => opsApi().syncRevenue(detail.data!.id),
                          t('xRoyalty.synced'),
                        )
                      }
                    >
                      <RefreshCw /> {t('xRoyalty.sync')}
                    </Button>
                  )}
                  {!locked && !pending && can('royalty.calculate') && (
                    <Button
                      disabled={busy !== null}
                      loading={busy === 'run'}
                      onClick={() =>
                        void act(
                          'run',
                          () => opsApi().runCalculation(detail.data!.id),
                          t('xRoyalty.calculated'),
                        )
                      }
                    >
                      <Play /> {t('royalties.run')}
                    </Button>
                  )}
                  {runReady && !locked && can('royalty.calculate') && (
                    <Button
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => void verify(run!.id)}
                    >
                      <ShieldCheck /> {t('xRoyalty.verify')}
                    </Button>
                  )}
                  {runReady && !locked && !pending && can('royalty.calculate') && (
                    <Button
                      disabled={busy !== null}
                      onClick={() =>
                        void act(
                          'request',
                          () => opsApi().requestRunApproval(run!.id),
                          t('royalties.requested'),
                        )
                      }
                    >
                      <Send /> {t('royalties.requestApproval')}
                    </Button>
                  )}
                  {pending && can('royalty.approve') && (
                    <Button
                      disabled={own || busy !== null}
                      onClick={() =>
                        void act(
                          'approve',
                          () => getApi().decideApproval(pending.id, true),
                          t('royalties.approved'),
                        )
                      }
                    >
                      <Lock /> {t('royalties.approve')}
                    </Button>
                  )}
                  {status === 'approved' && can('royalty.approve') && (
                    <Button
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() =>
                        void act(
                          'close',
                          () => opsApi().closePeriod(detail.data!.id),
                          t('xRoyalty.closed'),
                        )
                      }
                    >
                      {t('xRoyalty.close')}
                    </Button>
                  )}
                </div>
              </div>
            </CardBody>
          </Card>
          <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader
                title={t('xRoyalty.preview')}
                description={run?.completedAt ? formatDateTime(run.completedAt, locale) : undefined}
              />
              {!run ? (
                <CardBody className="text-sm text-fg-subtle">{t('xRoyalty.noRun')}</CardBody>
              ) : !runDetail.data ? (
                <CardBody>
                  <Skeleton className="h-48" />
                </CardBody>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-fg-subtle">
                      <tr>
                        <th className="px-4 py-2 font-medium sm:px-5">{t('xRoyalty.holder')}</th>
                        <th className="px-3 py-2 text-right font-medium">{t('xRoyalty.plays')}</th>
                        <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                          {t('xRoyalty.share')}
                        </th>
                        <th className="px-5 py-2 text-right font-medium">{t('xRoyalty.amount')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line tabular">
                      {runDetail.data.statements.map((s) => (
                        <tr key={s.id}>
                          <td className="px-5 py-2.5">
                            <button
                              type="button"
                              className="font-medium text-fg underline-offset-2 hover:text-accent hover:underline"
                              onClick={() => setStatement(s.id)}
                            >
                              {s.holderName}
                            </button>{' '}
                            <Badge className="ml-1">
                              {t(`xRoyalty.holderTypes.${s.holderType}`)}
                            </Badge>
                            {run && s.platformShareBps !== run.config.platformShareBps && (
                              <span className="block text-xs text-fg-subtle">
                                {t('xShare.column')}: {s.platformShareBps / 100}%
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {formatNumber(s.countedPlays + s.heldPlays, locale)}
                          </td>
                          <td className="hidden px-3 py-2.5 text-right text-fg-muted sm:table-cell">
                            {formatPercent(s.sharePpm / 1_000_000, locale, 2)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right sm:px-5">
                            {formatUzs(minorToUzs(s.amountMinor), locale)}
                            {s.heldAmountMinor !== '0' && (
                              <span className="block text-xs text-amber-300">
                                {t('xRoyalty.held')}:{' '}
                                {formatUzs(minorToUzs(s.heldAmountMinor), locale)}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {!runDetail.data.statements.length && (
                        <tr>
                          <td colSpan={4} className="px-5 py-4 text-fg-subtle">
                            {t('common.noResults')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card className="min-w-0">
              <CardHeader title={t('xRoyalty.topTracks')} />
              {!runDetail.data ? (
                <CardBody>
                  <Skeleton className="h-48" />
                </CardBody>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {runDetail.data.tracks.slice(0, 12).map((tr) => (
                    <li key={tr.trackId} className="flex items-center gap-3 px-5 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-fg">{tr.trackTitle}</span>
                      <span className="tabular text-fg-muted">
                        {formatNumber(tr.countedPlays, locale)}
                        {tr.excludedPlays ? (
                          <span className="ml-1 text-xs text-red-300">
                            −{formatNumber(tr.excludedPlays, locale)}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-right tabular text-fg sm:w-32">
                        {formatUzs(minorToUzs(tr.amountMinor), locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {can('payouts.execute') && (
            <Card className="mt-4">
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <Wallet className="size-4 text-fg-subtle" /> {t('xRoyalty.payouts')}
                  </span>
                }
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!locked || busy !== null}
                    onClick={() =>
                      void act(
                        'export',
                        () => opsApi().requestPayoutExport(),
                        t('xRoyalty.exportRequested'),
                      )
                    }
                  >
                    <Send /> {t('xRoyalty.requestExport')}
                  </Button>
                }
              />
              <ul className="divide-y divide-line text-sm">
                {(batches.data ?? []).map((b) => (
                  <li key={b.approvalId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <span className="font-mono text-xs text-fg-subtle">
                      {b.approvalId.slice(0, 8)}
                    </span>
                    <span className="flex-1 text-fg-muted">
                      {formatDateTime(b.requestedAt, locale)} ·{' '}
                      {t('xRoyalty.payoutCount', { n: b.payoutCount })}
                    </span>
                    <StatusBadge status={b.status === 'executed' ? 'approved' : b.status} />
                    {b.status === 'executed' && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void act(
                              'csv',
                              () => opsApi().downloadPayoutCsv(b.approvalId),
                              t('xRoyalty.downloaded'),
                            )
                          }
                        >
                          <Download /> CSV
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy !== null}
                          onClick={() =>
                            void act(
                              'paid',
                              () => opsApi().markPaid(b.approvalId),
                              t('xRoyalty.marked'),
                            )
                          }
                        >
                          {t('xRoyalty.markPaid')}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-ghost"
                          disabled={busy !== null}
                          onClick={() => setFailBatch(b.approvalId)}
                        >
                          {t('xGaps.royalty.markFailed')}
                        </Button>
                      </>
                    )}
                  </li>
                ))}
                {batches.data && !batches.data.length && (
                  <li className="px-5 py-4 text-fg-subtle">{t('xRoyalty.noBatches')}</li>
                )}
              </ul>
            </Card>
          )}
        </>
      )}
      {detail.data && (
        <RevenueInputsCard
          periodId={detail.data.id}
          inputs={detail.data.revenueInputs}
          locked={locked}
        />
      )}
      <HoldsCard />
      {can('payouts.execute') && <PayoutAccountsCard />}
      <StatementDialog statementId={statement} onClose={() => setStatement(null)} />
      <MarkFailedDialog
        batchId={failBatch}
        onClose={() => setFailBatch(null)}
        onDone={() => void refresh()}
      />
    </>
  );
}
