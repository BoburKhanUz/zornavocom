'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, RotateCcw, Sparkles, Undo2, X } from 'lucide-react';
import type { PresaleAdminItem, PresalePurchaseAdminItem, PresaleStatus } from '@zornavo/shared';
import {
  Badge,
  Button,
  DataTable,
  DefinitionList,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  PageHeader,
  Sheet,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  formatDateTime,
  formatUzs,
  toast,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { presaleAdminApi } from '@/lib/api-ext/presale';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { PresaleSettingsPanel } from '@/components/presale/presale-settings';

const TONE: Record<PresaleStatus, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  draft: 'neutral',
  pending_review: 'warning',
  approved: 'info',
  rejected: 'danger',
  live: 'success',
  ended: 'neutral',
  cancelled: 'neutral',
};
const PROVIDERS: Record<PresalePurchaseAdminItem['provider'], string> = {
  click: 'Click',
  payme: 'Payme',
  uzum: 'Uzum',
  card: 'Uzcard / Humo',
  app_store: 'App Store',
  google_play: 'Google Play',
};

/** "Erta tinglash" (presale) admin bo'limi: moderatsiya navbati, barcha presale'lar, xaridlar/qaytarish, sozlamalar. */
export default function PresalesPage() {
  const { t } = useT();
  const { can } = useSession();
  return (
    <>
      <PageHeader title={t('xPresale.title')} description={t('xPresale.subtitle')} />
      <Tabs defaultValue="queue">
        <TabsList aria-label={t('xPresale.title')}>
          <TabsTrigger value="queue">{t('xPresale.tabs.queue')}</TabsTrigger>
          <TabsTrigger value="all">{t('xPresale.tabs.all')}</TabsTrigger>
          {can('billing.read') && (
            <TabsTrigger value="purchases">{t('xPresale.tabs.purchases')}</TabsTrigger>
          )}
          {can('settings.manage') && (
            <TabsTrigger value="settings">{t('xPresale.tabs.settings')}</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="queue">
          <PresaleTable status="pending_review" />
        </TabsContent>
        <TabsContent value="all">
          <PresaleTable />
        </TabsContent>
        {can('billing.read') && (
          <TabsContent value="purchases">
            <PurchasesTable />
          </TabsContent>
        )}
        {can('settings.manage') && (
          <TabsContent value="settings">
            <PresaleSettingsPanel />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}

function PresaleTable({ status }: { status?: PresaleStatus }) {
  const { t, locale } = useT();
  const q = useQuery({
    queryKey: ['presale', 'admin', 'list', status ?? 'all'],
    queryFn: () => presaleAdminApi().list({ status }),
  });
  const [open, setOpen] = useState<PresaleAdminItem | null>(null);
  const columns: Column<PresaleAdminItem>[] = [
    {
      id: 'release',
      header: t('xPresale.cols.release'),
      primary: true,
      sortValue: (p) => p.albumTitle,
      cell: (p) => (
        <span className="flex flex-col">
          <span className="font-medium text-fg">{p.albumTitle}</span>
          <span className="text-xs text-fg-subtle">{p.artistName}</span>
        </span>
      ),
    },
    {
      id: 'status',
      header: t('xPresale.cols.status'),
      sortValue: (p) => p.status,
      cell: (p) => (
        <Badge tone={TONE[p.status]} dot>
          {t(`xPresale.status.${p.status}`)}
        </Badge>
      ),
    },
    {
      id: 'price',
      header: t('xPresale.cols.price'),
      align: 'right',
      sortValue: (p) => p.priceUzs,
      cell: (p) => <span className="tabular">{formatUzs(p.priceUzs, locale)}</span>,
    },
    {
      id: 'window',
      header: t('xPresale.cols.window'),
      hideOnMobile: true,
      sortValue: (p) => p.premiereAt,
      cell: (p) => (
        <span className="text-xs">
          {formatDateTime(p.startsAt, locale)} → {formatDateTime(p.premiereAt, locale)}
        </span>
      ),
    },
    {
      id: 'label',
      header: t('xPresale.cols.label'),
      hideOnMobile: true,
      cell: (p) =>
        p.labelName ? (
          <span className="text-xs">
            {p.labelName} · {t(`xPresale.labelApproval.${p.labelApproval}`)}
          </span>
        ) : (
          '—'
        ),
    },
    {
      id: 'sales',
      header: t('xPresale.cols.sales'),
      align: 'right',
      sortValue: (p) => p.salesCount,
      cell: (p) => <span className="tabular">{p.salesCount}</span>,
    },
    {
      id: 'submitted',
      header: t('xPresale.cols.submitted'),
      hideOnMobile: true,
      sortValue: (p) => p.submittedAt ?? '',
      cell: (p) => (p.submittedAt ? formatDateTime(p.submittedAt, locale) : '—'),
    },
  ];
  return (
    <>
      <DataTable
        label={t('xPresale.title')}
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(p) => p.id}
        searchText={(p) => `${p.albumTitle} ${p.artistName}`}
        storageKey={`admin-presales-${status ?? 'all'}`}
        initialSort={{ id: 'submitted', dir: 'asc' }}
        onRowClick={setOpen}
        empty={
          <EmptyState
            icon={<Sparkles />}
            title={status ? t('xPresale.queueEmpty') : t('xPresale.allEmpty')}
          />
        }
      />
      {open && <PresaleSheet item={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PresaleSheet({ item, onClose }: { item: PresaleAdminItem; onClose: () => void }) {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const d = useQuery({
    queryKey: ['presale', 'admin', 'detail', item.id],
    queryFn: () => presaleAdminApi().detail(item.id),
  });
  const p = d.data ?? item;
  const [mode, setMode] = useState<'reject' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      void qc.invalidateQueries({ queryKey: ['presale', 'admin'] });
      onClose();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const canModerate = can('moderation.review');
  const reasonOk = reason.trim().length >= 3;
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={p.albumTitle}
      description={p.artistName}
      closeLabel={t('common.close')}
      footer={
        canModerate && (
          <div className="flex flex-wrap justify-end gap-2">
            {p.status === 'pending_review' && mode === null && (
              <>
                <Button variant="secondary" onClick={() => setMode('reject')}>
                  <X /> {t('xPresale.reject')}
                </Button>
                <Button
                  loading={busy}
                  onClick={() =>
                    void run(
                      () => presaleAdminApi().decide(p.id, { decision: 'approve' }),
                      t('xPresale.approved'),
                    )
                  }
                >
                  <Check /> {t('xPresale.approve')}
                </Button>
              </>
            )}
            {(p.status === 'approved' || p.status === 'live' || p.status === 'pending_review') &&
              mode === null && (
                <Button variant="danger" onClick={() => setMode('cancel')}>
                  <Ban /> {t('xPresale.cancel')}
                </Button>
              )}
            {mode && (
              <>
                <Button variant="secondary" onClick={() => setMode(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="danger"
                  disabled={!reasonOk}
                  loading={busy}
                  onClick={() =>
                    void (mode === 'reject'
                      ? run(
                          () =>
                            presaleAdminApi().decide(p.id, {
                              decision: 'reject',
                              reason: reason.trim(),
                            }),
                          t('xPresale.rejected'),
                        )
                      : run(
                          () => presaleAdminApi().cancel(p.id, reason.trim()),
                          t('xPresale.cancelled'),
                        ))
                  }
                >
                  {mode === 'reject' ? t('xPresale.reject') : t('xPresale.cancel')}
                </Button>
              </>
            )}
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <Badge tone={TONE[p.status]} dot className="self-start">
          {t(`xPresale.status.${p.status}`)}
        </Badge>
        <DefinitionList
          items={[
            {
              label: t('xPresale.cols.price'),
              value: `${formatUzs(p.priceUzs, locale)}${p.allowPayMore ? ' · ×2/×3' : ''}`,
            },
            {
              label: t('xPresale.cols.window'),
              value: `${formatDateTime(p.startsAt, locale)} → ${formatDateTime(p.premiereAt, locale)}`,
            },
            {
              label: t('xPresale.rights'),
              value: p.rightsWarrantyAccepted ? t('xPresale.rightsYes') : t('xPresale.rightsNo'),
            },
            {
              label: t('xPresale.cols.label'),
              value: p.labelName
                ? `${p.labelName} · ${t(`xPresale.labelApproval.${p.labelApproval}`)}`
                : '—',
            },
            { label: t('xPresale.albumStatus'), value: p.albumStatus },
            {
              label: t('xPresale.preview'),
              value: p.previewReady ? t('xPresale.previewReady') : t('xPresale.previewPending'),
            },
            {
              label: t('xPresale.cols.sales'),
              value: `${p.salesCount} · ${formatUzs(p.grossUzs, locale)}`,
            },
          ]}
        />
        {p.labelApproval === 'pending' && (
          <p className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">
            {t('xPresale.labelPendingNote')}
          </p>
        )}
        {p.rejectionReason && (
          <p className="whitespace-pre-line rounded-lg bg-red-500/10 p-3 text-sm text-red-200">
            {p.rejectionReason}
          </p>
        )}
        {mode && (
          <Field
            label={mode === 'reject' ? t('xPresale.rejectReason') : t('xPresale.cancelReason')}
            hint={mode === 'cancel' ? t('xPresale.cancelBody') : undefined}
          >
            <Textarea
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        )}
      </div>
    </Sheet>
  );
}

function PurchasesTable() {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['presale', 'admin', 'purchases'],
    queryFn: () => presaleAdminApi().purchases({}),
  });
  const [refund, setRefund] = useState<PresalePurchaseAdminItem | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoreOf, setRestoreOf] = useState<PresalePurchaseAdminItem | null>(null);
  const store = refund?.provider === 'app_store' || refund?.provider === 'google_play';
  const isStore = (x: PresalePurchaseAdminItem) =>
    x.provider === 'app_store' || x.provider === 'google_play';
  // API bilan bir xil qoida (isRestorable): doʻkon xaridi `refunded` yoki istalgan `manual_required` (pul hali qaytmagan).
  const restorable = (x: PresalePurchaseAdminItem) =>
    (isStore(x) && x.status === 'refunded' && x.refundState === 'refunded') ||
    x.refundState === 'manual_required';
  const doRestore = async () => {
    if (!restoreOf) return;
    setBusy(true);
    try {
      await presaleAdminApi().restore(restoreOf.id, reason.trim());
      toast.success(t('xPresale.restoreRequested'));
      setRestoreOf(null);
      setReason('');
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const manual = refund?.refundState === 'manual_required';
  const doRefund = async () => {
    if (!refund) return;
    setBusy(true);
    try {
      if (manual) {
        await presaleAdminApi().markRefunded(refund.id);
        toast.success(t('xPresale.markedRefunded'));
      } else {
        const r = await presaleAdminApi().refund(refund.id, reason.trim());
        if (r.outcome === 'refunded') toast.success(t('xPresale.refundResult.refunded'));
        else toast.warning(t(`xPresale.refundResult.${r.outcome}`));
      }
      setRefund(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['presale', 'admin', 'purchases'] });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const columns: Column<PresalePurchaseAdminItem>[] = [
    {
      id: 'supporter',
      header: t('xPresale.cols.supporter'),
      sortValue: (x) => x.supporterNumber ?? 0,
      cell: (x) => (x.supporterNumber ? `#${x.supporterNumber}` : '—'),
    },
    {
      id: 'user',
      header: t('xPresale.cols.user'),
      primary: true,
      sortValue: (x) => x.userDisplay,
      cell: (x) => (
        <span className="flex flex-col">
          <span className="font-medium text-fg">{x.userDisplay}</span>
          <span className="text-xs text-fg-subtle">{x.albumTitle}</span>
        </span>
      ),
    },
    {
      id: 'amount',
      header: t('xPresale.cols.amount'),
      align: 'right',
      sortValue: (x) => x.amountUzs,
      cell: (x) => (
        <span className="tabular">
          {formatUzs(x.amountUzs, locale)}
          {x.payMoreUzs > 0 && (
            <span className="block text-[11px] text-accent">
              +{formatUzs(x.payMoreUzs, locale)}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'provider',
      header: t('xPresale.cols.provider'),
      cell: (x) => <Badge>{PROVIDERS[x.provider]}</Badge>,
    },
    {
      id: 'status',
      header: t('xPresale.cols.status'),
      sortValue: (x) => x.status,
      cell: (x) => (
        <Badge
          tone={
            x.status === 'paid'
              ? 'success'
              : x.status === 'refunded'
                ? 'purple'
                : x.status === 'failed'
                  ? 'danger'
                  : 'neutral'
          }
        >
          {t(`xPresale.purchaseStatus.${x.status}`)}
        </Badge>
      ),
    },
    {
      id: 'refund',
      header: t('xPresale.cols.refund'),
      hideOnMobile: true,
      cell: (x) =>
        x.refundState === 'none' ? (
          '—'
        ) : (
          <Badge tone={x.refundState === 'manual_required' ? 'warning' : 'neutral'}>
            {t(`xPresale.refundState.${x.refundState}`)}
          </Badge>
        ),
    },
    {
      id: 'fiscal',
      header: t('xPresale.cols.fiscal'),
      hideOnMobile: true,
      cell: (x) => x.fiscalReceiptStatus ?? '—',
    },
    {
      id: 'paidAt',
      header: t('xPresale.cols.paidAt'),
      sortValue: (x) => x.paidAt ?? '',
      cell: (x) => (x.paidAt ? formatDateTime(x.paidAt, locale) : '—'),
    },
  ];
  return (
    <>
      <DataTable
        label={t('xPresale.tabs.purchases')}
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(x) => x.id}
        searchText={(x) => `${x.userDisplay} ${x.albumTitle} ${x.id}`}
        storageKey="admin-presale-purchases"
        initialSort={{ id: 'paidAt', dir: 'desc' }}
        rowActions={(x) =>
          can('billing.refund') && (
            <>
              {x.refundState === 'manual_required' ? (
                <Button size="sm" variant="ghost" onClick={() => setRefund(x)}>
                  <Check /> {t('xPresale.markRefunded')}
                </Button>
              ) : x.status === 'paid' && x.refundState === 'none' ? (
                <Button size="sm" variant="ghost" onClick={() => setRefund(x)}>
                  <RotateCcw /> {t('xPresale.refund')}
                </Button>
              ) : null}
              {restorable(x) && (
                <Button size="sm" variant="ghost" onClick={() => setRestoreOf(x)}>
                  <Undo2 /> {t('xPresale.restore')}
                </Button>
              )}
            </>
          )
        }
        empty={<EmptyState icon={<Sparkles />} title={t('xPresale.purchasesEmpty')} />}
      />
      <Dialog open={!!refund} onOpenChange={(o) => !o && setRefund(null)}>
        <DialogContent
          title={t('xPresale.refundTitle', {
            amount: refund ? formatUzs(refund.amountUzs, locale) : '',
          })}
          description={manual ? undefined : store ? t('xPresale.store') : t('xPresale.refundBody')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRefund(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy || (!manual && reason.trim().length < 3)}
                onClick={() => void doRefund()}
              >
                <RotateCcw /> {manual ? t('xPresale.markRefunded') : t('xPresale.refund')}
              </Button>
            </>
          }
        >
          {!manual && (
            <Field label={t('xPresale.refundReason')}>
              <Textarea
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={!!restoreOf} onOpenChange={(o) => !o && setRestoreOf(null)}>
        <DialogContent
          title={t('xPresale.restoreTitle', {
            amount: restoreOf ? formatUzs(restoreOf.amountUzs, locale) : '',
          })}
          description={t('xPresale.restoreBody')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRestoreOf(null)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={busy || reason.trim().length < 3} onClick={() => void doRestore()}>
                <Undo2 /> {t('xPresale.restore')}
              </Button>
            </>
          }
        >
          <Field label={t('xPresale.refundReason')}>
            <Textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </DialogContent>
      </Dialog>
    </>
  );
}
