'use client';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, Info, Lock, Play, Send, Users } from 'lucide-react';
import type { ApprovalRequest, RoyaltyPeriod } from '@zornavo/shared';
import {
  Badge,
  BarList,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  PageHeader,
  Skeleton,
  Stepper,
  StatusBadge,
  downloadCsv,
  formatCompact,
  formatNumber,
  formatUzs,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { canApproveRequest } from '@/lib/permissions';
import { ROYALTY_UI_STAGES, royaltyStatusLabel, royaltyUiStage } from '@/lib/royalty';
import { useSession } from '@/components/session';
import { PayoutAccountsCard } from './payout-accounts-card';
import { HoldsCard } from './royalty-extras';
import { ResourceTable } from '@/components/resource-table';

/** Mock (demo) rejimi uchun soddalashtirilgan oqim — real API'siz. Real rejim: `real-royalties.tsx`. */
export function MockRoyalties() {
  const { t, locale } = useT();
  const { me, can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const q = useResource('royalties');
  const approvals = useResource('approvals');
  const payees = useResource('payees');
  const current = q.data?.[0];
  const req = approvals.data?.find(
    (a) => a.action === 'royalties.approve' && a.status === 'pending',
  );
  const setPeriod = (p: Partial<RoyaltyPeriod>) =>
    qc.setQueryData<RoyaltyPeriod[]>(['res', 'royalties'], (l) =>
      l?.map((x, i) => (i === 0 ? { ...x, ...p } : x)),
    );
  const requestApproval = async () => {
    if (!current || !(await stepUp('royalties.approve'))) return;
    const r = await api.requestApproval(
      'royalties.approve',
      `${current.period}: ${formatNumber(current.countedStreams, locale)}`,
    );
    qc.setQueryData<ApprovalRequest[]>(['res', 'approvals'], (l) => [r, ...(l ?? [])]);
    toast.success(t('royalties.requested'));
  };
  const approve = async () => {
    if (!req || !(await stepUp('royalties.approve'))) return;
    try {
      const r = await api.decideApproval(req.id, true);
      qc.setQueryData<ApprovalRequest[]>(['res', 'approvals'], (l) =>
        l?.map((a) => (a.id === r.id ? r : a)),
      );
      setPeriod({ status: 'approved', approvedBy: me.displayName });
      toast.success(t('royalties.approved'));
    } catch {
      toast.error(t('royalties.ownRequest'));
    }
  };
  const exportCsv = async () => {
    if (!current || !(await stepUp('payouts.export'))) return;
    await api.action('payouts.export', { target: current.period });
    downloadCsv(`zornavo-payouts-${current.period}.csv`, [
      ['payee', 'streams', 'amount_uzs'],
      ...(payees.data ?? []).map((p) => [p.name, p.streams, p.amountUzs]),
    ]);
  };
  const stage = current ? ROYALTY_UI_STAGES.indexOf(royaltyUiStage(current.status, !!req)) : 0;
  const canApprove = !!req && canApproveRequest(me, req);
  return (
    <>
      <PageHeader title={t('royalties.title')} description={t('royalties.subtitle')} />
      {!current ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : (
        <>
          <Callout tone="info" icon={<Info />} className="mb-4">
            {t('royalties.freeNote')}
          </Callout>
          <Card className="mb-4">
            <CardHeader
              title={`${t('cols.period')}: ${current.period}`}
              action={<StatusBadge status={royaltyStatusLabel(current.status, !!req)} />}
            />
            <CardBody className="flex flex-col gap-5">
              <Stepper
                steps={ROYALTY_UI_STAGES.map((s) => ({ id: s, label: t(`status.${s}`) }))}
                current={stage}
                completed={new Set(ROYALTY_UI_STAGES.map((_, i) => i).filter((i) => i < stage))}
              />
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label={t('royalties.pool')}
                  value={current.poolUzs}
                  format={(v) => formatUzs(v, locale)}
                />
                <KpiCard
                  label={t('royalties.platformShare')}
                  value={current.platformSharePercent}
                  format={(v) => `${v}%`}
                />
                <KpiCard
                  label={t('cols.streams')}
                  value={current.countedStreams}
                  format={(v) => formatCompact(v, locale)}
                />
                <KpiCard
                  label={t('royalties.excludedStreams')}
                  value={current.excludedStreams}
                  format={(v) => formatCompact(v, locale)}
                />
              </div>
              <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
                <p className="flex-1 text-sm text-fg-muted">
                  {req ? (
                    canApprove ? (
                      t('royalties.approvalNeeded')
                    ) : req.requestedBy === me.id ? (
                      t('royalties.ownRequest')
                    ) : (
                      t('royalties.approvalNeeded')
                    )
                  ) : current.status === 'approved' ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300">
                      <CheckCircle2 className="size-4" /> {t('royalties.approved')}
                    </span>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2">
                  {current.status === 'open' && can('royalty.calculate') && (
                    <Button onClick={() => setPeriod({ status: 'calculated' })}>
                      <Play /> {t('royalties.run')}
                    </Button>
                  )}
                  {current.status === 'calculated' && !req && can('royalty.calculate') && (
                    <Button onClick={() => void requestApproval()}>
                      <Send /> {t('royalties.requestApproval')}
                    </Button>
                  )}
                  {req && can('royalty.approve') && (
                    <Button disabled={!canApprove} onClick={() => void approve()}>
                      <Lock /> {t('royalties.approve')}
                    </Button>
                  )}
                  {can('payouts.execute') && (
                    <Button
                      variant="secondary"
                      disabled={current.status !== 'approved' && current.status !== 'closed'}
                      onClick={() => void exportCsv()}
                    >
                      <Download /> {t('royalties.exportCsv')}
                    </Button>
                  )}
                </div>
              </div>
            </CardBody>
          </Card>
        </>
      )}
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <ResourceTable
          resource="royalties"
          label={t('royalties.title')}
          columns={[
            {
              id: 'period',
              header: t('cols.period'),
              primary: true,
              sortValue: (r) => r.period,
              cell: (r) => (
                <span className="whitespace-nowrap font-medium text-fg">{r.period}</span>
              ),
            },
            {
              id: 'streams',
              header: t('cols.streams'),
              align: 'right',
              sortValue: (r) => r.countedStreams,
              cell: (r) => formatNumber(r.countedStreams, locale),
            },
            {
              id: 'excl',
              header: t('royalties.excludedStreams'),
              align: 'right',
              cell: (r) => formatNumber(r.excludedStreams, locale),
              hideOnMobile: true,
            },
            {
              id: 'pool',
              header: t('royalties.pool'),
              align: 'right',
              cell: (r) => (
                <span className="whitespace-nowrap">{formatUzs(r.poolUzs, locale)}</span>
              ),
            },
            {
              id: 'by',
              header: t('cols.decidedBy'),
              cell: (r) => r.approvedBy ?? '—',
              hideOnMobile: true,
            },
            {
              id: 'status',
              header: t('cols.status'),
              cell: (r) => <StatusBadge status={r.status} />,
            },
          ]}
        />
        <Card className="self-start 2xl:max-w-none">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Users className="size-4 text-fg-subtle" /> {t('royalties.topPayees')}
              </span>
            }
          />
          <CardBody>
            {payees.data ? (
              <BarList
                items={payees.data.map((p) => ({
                  label: p.name,
                  value: p.streams,
                  hint: <Badge>{formatUzs(p.amountUzs, locale)}</Badge>,
                }))}
                valueFormat={(v) => formatCompact(v, locale)}
              />
            ) : (
              <Skeleton className="h-60" />
            )}
          </CardBody>
        </Card>
      </div>
      <HoldsCard />
      {can('payouts.execute') && <PayoutAccountsCard />}
    </>
  );
}
