'use client';
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Transaction } from '@zornavo/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  StatusBadge,
  Textarea,
  formatDateTime,
  formatUzs,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useInvalidate } from '@/lib/hooks';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';

const PROVIDERS = { click: 'Click', payme: 'Payme', uzum: 'Uzum', card: 'Uzcard / Humo' } as const;

export default function PaymentsPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const invalidate = useInvalidate();
  const [refund, setRefund] = useState<Transaction | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const amountOk =
    !amount || (Number(amount) > 0 && refund !== null && Number(amount) <= refund.amountUzs);
  const doRefund = async () => {
    if (!refund) return;
    setBusy(true);
    try {
      const r = await opsApi().refund(refund.id, {
        reason: reason.trim(),
        ...(amount ? { amountMinor: String(Math.round(Number(amount) * 100)) } : {}),
      });
      toast.success(
        r.status === 'succeeded' ? t('payments.refunded') : t('xFinance.refundPending'),
      );
      setRefund(null);
      setReason('');
      setAmount('');
      await invalidate('transactions');
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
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
          {
            id: 'provider',
            label: t('cols.provider'),
            options: Object.entries(PROVIDERS).map(([v, l]) => ({ value: v, label: l })),
            predicate: (x, v) => x.provider === v,
          },
          {
            id: 'status',
            label: t('cols.status'),
            options: ['succeeded', 'failed', 'pending', 'refunded'].map((s) => ({
              value: s,
              label: t(`status.${s as 'paid'}`),
            })),
            predicate: (x, v) => x.status === v,
          },
        ]}
        columns={[
          {
            id: 'id',
            header: 'ID',
            cell: (x) => (
              <span className="flex flex-col">
                <span className="font-mono text-xs text-fg">{x.id}</span>
                <span className="font-mono text-[11px] text-fg-subtle">{x.providerTxnId}</span>
              </span>
            ),
            hideOnMobile: true,
          },
          {
            id: 'user',
            header: t('cols.user'),
            primary: true,
            sortValue: (x) => x.userName,
            cell: (x) => <span className="font-medium text-fg">{x.userName}</span>,
          },
          {
            id: 'provider',
            header: t('cols.provider'),
            cell: (x) => <Badge>{PROVIDERS[x.provider]}</Badge>,
          },
          {
            id: 'plan',
            header: t('cols.plan'),
            cell: (x) => (x.plan === 'free' ? 'Free' : t(`plans.names.${x.plan}`)),
            hideOnMobile: true,
          },
          {
            id: 'amount',
            header: t('cols.amount'),
            align: 'right',
            sortValue: (x) => x.amountUzs,
            cell: (x) => <span className="tabular">{formatUzs(x.amountUzs, locale)}</span>,
          },
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (x) => x.createdAt,
            cell: (x) => formatDateTime(x.createdAt, locale),
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (x) => (
              <span className="flex flex-col items-start gap-0.5">
                <StatusBadge status={x.status} />
                {x.errorCode && (
                  <span className="font-mono text-[11px] text-red-300">{x.errorCode}</span>
                )}
              </span>
            ),
          },
        ]}
        rowActions={(x) =>
          can('billing.refund') &&
          x.status === 'succeeded' && (
            <Button size="sm" variant="ghost" onClick={() => setRefund(x)}>
              <RotateCcw /> {t('payments.refund')}
            </Button>
          )
        }
      />
      <Dialog open={!!refund} onOpenChange={(o) => !o && setRefund(null)}>
        <DialogContent
          title={t('payments.refundConfirm', {
            amount: refund ? formatUzs(refund.amountUzs, locale) : '',
          })}
          description={t('payments.refundBody')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRefund(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy || reason.trim().length < 3 || !amountOk}
                onClick={() => void doRefund()}
              >
                <RotateCcw /> {t('payments.refund')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field
              label={t('xFinance.refundAmount')}
              hint={t('xFinance.refundFull')}
              error={amountOk ? undefined : t('validation.invalid')}
            >
              <Input
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
              />
            </Field>
            <Field label={t('xFinance.refundReason')}>
              <Textarea
                rows={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
