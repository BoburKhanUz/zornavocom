'use client';
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Transaction } from '@zornavo/shared';
import { Badge, Button, ConfirmDialog, PageHeader, StatusBadge, formatDateTime, formatUzs } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useUpdateRow } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';

const PROVIDERS = { click: 'Click', payme: 'Payme', uzum: 'Uzum', card: 'Uzcard / Humo' } as const;

export default function PaymentsPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const upd = useUpdateRow('transactions');
  const [refund, setRefund] = useState<Transaction | null>(null);
  return (
    <>
      <PageHeader title={t('payments.title')} description={t('payments.subtitle')} />
      <ResourceTable
        resource="transactions"
        label={t('payments.title')}
        searchText={(x) => `${x.userName} ${x.providerTxnId} ${x.id}`}
        initialSort={{ id: 'at', dir: 'desc' }}
        pageSize={20}
        filters={[
          { id: 'provider', label: t('cols.provider'), options: Object.entries(PROVIDERS).map(([v, l]) => ({ value: v, label: l })), predicate: (x, v) => x.provider === v },
          { id: 'status', label: t('cols.status'), options: ['succeeded', 'failed', 'pending', 'refunded'].map((s) => ({ value: s, label: t(`status.${s as 'paid'}`) })), predicate: (x, v) => x.status === v },
        ]}
        columns={[
          { id: 'id', header: 'ID', cell: (x) => <span className="flex flex-col"><span className="font-mono text-xs text-fg">{x.id}</span><span className="font-mono text-[11px] text-fg-subtle">{x.providerTxnId}</span></span>, hideOnMobile: true },
          { id: 'user', header: t('cols.user'), primary: true, sortValue: (x) => x.userName, cell: (x) => <span className="font-medium text-fg">{x.userName}</span> },
          { id: 'provider', header: t('cols.provider'), cell: (x) => <Badge>{PROVIDERS[x.provider]}</Badge> },
          { id: 'plan', header: t('cols.plan'), cell: (x) => (x.plan === 'free' ? 'Free' : t(`plans.names.${x.plan}`)), hideOnMobile: true },
          { id: 'amount', header: t('cols.amount'), align: 'right', sortValue: (x) => x.amountUzs, cell: (x) => <span className="tabular">{formatUzs(x.amountUzs, locale)}</span> },
          { id: 'at', header: t('cols.date'), sortValue: (x) => x.createdAt, cell: (x) => formatDateTime(x.createdAt, locale) },
          { id: 'status', header: t('cols.status'), cell: (x) => <span className="flex flex-col items-start gap-0.5"><StatusBadge status={x.status} />{x.errorCode && <span className="font-mono text-[11px] text-red-300">{x.errorCode}</span>}</span> },
        ]}
        rowActions={(x) => can('payments.refund') && x.status === 'succeeded' && <Button size="sm" variant="ghost" onClick={() => setRefund(x)}><RotateCcw /> {t('payments.refund')}</Button>}
      />
      <ConfirmDialog
        open={!!refund}
        onOpenChange={(o) => !o && setRefund(null)}
        title={t('payments.refundConfirm', { amount: refund ? formatUzs(refund.amountUzs, locale) : '' })}
        description={t('payments.refundBody')}
        confirmLabel={t('payments.refund')}
        cancelLabel={t('common.cancel')}
        onConfirm={async () => { if (!refund) return; await api.action('payments.refund', { target: refund.id }); upd(refund.id, { status: 'refunded' }, { message: t('payments.refunded') }); setRefund(null); }}
      />
    </>
  );
}
