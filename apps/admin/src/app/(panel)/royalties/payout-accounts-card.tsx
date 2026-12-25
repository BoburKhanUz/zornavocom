'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Landmark, ShieldCheck, X } from 'lucide-react';
import type { PayoutAccountAdmin, PayoutAccountAdminDetails } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Skeleton,
  formatDateTime,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';

type StatusFilter = PayoutAccountAdmin['status'] | 'all';
const FILTERS: StatusFilter[] = ['pending_verification', 'verified', 'rejected', 'all'];
const TONE: Record<PayoutAccountAdmin['status'], 'warning' | 'success' | 'danger' | 'neutral'> = {
  pending_verification: 'warning',
  verified: 'success',
  rejected: 'danger',
  disabled: 'neutral',
};

/**
 * SEC2-N10: to'lov rekvizitlarini tekshirish (payouts.execute). Tasdiqlangan hisoblar keyingi to'lov paketiga tushadi.
 * To'liq rekvizitni ko'rish, tasdiqlash va rad etish — API step-up so'raydi (adminHttp avtomatik), audit'ga yoziladi.
 */
export function PayoutAccountsCard() {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<StatusFilter>('pending_verification');
  const q = useQuery({
    queryKey: ['payout-accounts', filter],
    queryFn: () => opsApi().payoutAccounts(filter),
  });
  const [details, setDetails] = useState<{
    account: PayoutAccountAdmin;
    data: PayoutAccountAdminDetails;
  } | null>(null);
  const [rejecting, setRejecting] = useState<PayoutAccountAdmin | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      await qc.invalidateQueries({ queryKey: ['payout-accounts'] });
      return true;
    } catch (e) {
      toast.error(errorText(e, t));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const showDetails = (a: PayoutAccountAdmin) =>
    run(`details:${a.id}`, async () =>
      setDetails({ account: a, data: await opsApi().payoutAccountDetails(a.id) }),
    );
  const reasonOk = reason.trim().length >= 3;

  return (
    <Card className="mt-4">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Landmark className="size-4 text-fg-subtle" aria-hidden />{' '}
            {t('xRoyalty.accounts.title')}
          </span>
        }
        description={t('xRoyalty.accounts.subtitle')}
        action={
          <div className="w-52">
            <Select
              aria-label={t('xRoyalty.accounts.filter')}
              value={filter}
              onValueChange={(v) => setFilter(v as StatusFilter)}
              options={FILTERS.map((f) => ({
                value: f,
                label: t(`xRoyalty.accounts.statuses.${f}`),
              }))}
            />
          </div>
        }
      />
      {q.isLoading ? (
        <div className="p-5">
          <Skeleton className="h-24" />
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-line text-sm" aria-live="polite">
          {(q.data ?? []).map((a) => (
            <li key={a.id} className="flex flex-col gap-3 px-5 py-3 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg">{a.holderDisplayName}</span>
                  <Badge>{t(`xRoyalty.holderTypes.${a.holderType}`)}</Badge>
                  <Badge tone={TONE[a.status]}>{t(`xRoyalty.accounts.statuses.${a.status}`)}</Badge>
                </p>
                <p className="mt-0.5 text-fg-muted">
                  {a.accountHolderName} · {a.bankName ?? '—'} ·{' '}
                  <span className="tabular font-mono tracking-wider">{a.accountMasked}</span>
                </p>
                <p className="text-xs text-fg-subtle">
                  {t('xRoyalty.accounts.submitted')}: {formatDateTime(a.createdAt, locale)}
                </p>
                {a.status === 'rejected' && a.rejectionReason && (
                  <p
                    className="mt-0.5 text-xs text-danger"
                    data-testid="payout-account-rejection-reason"
                  >
                    {t('xRoyalty.accounts.reason')}: {a.rejectionReason}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy === `details:${a.id}`}
                  disabled={busy !== null}
                  onClick={() => void showDetails(a)}
                >
                  <Eye aria-hidden /> {t('xRoyalty.accounts.showDetails')}
                </Button>
                {a.status === 'pending_verification' && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() => {
                        setReason('');
                        setRejecting(a);
                      }}
                    >
                      <X aria-hidden /> {t('xRoyalty.accounts.reject')}
                    </Button>
                    <Button
                      size="sm"
                      loading={busy === `verify:${a.id}`}
                      disabled={busy !== null}
                      onClick={() =>
                        void run(
                          `verify:${a.id}`,
                          () => opsApi().verifyPayoutAccount(a.id),
                          t('xRoyalty.accounts.verifiedToast'),
                        )
                      }
                    >
                      <ShieldCheck aria-hidden /> {t('xRoyalty.accounts.verify')}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
          {q.data && !q.data.length && (
            <li className="px-5 py-4 text-fg-subtle">{t('xRoyalty.accounts.empty')}</li>
          )}
        </ul>
      )}

      <Dialog open={!!details} onOpenChange={(o) => !o && setDetails(null)}>
        {details && (
          <DialogContent
            title={t('xRoyalty.accounts.details')}
            description={t('xRoyalty.accounts.detailsHint')}
            closeLabel={t('common.close')}
            footer={
              <Button variant="secondary" onClick={() => setDetails(null)}>
                {t('common.close')}
              </Button>
            }
          >
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-fg-subtle">{t('xRoyalty.accounts.holder')}</dt>
              <dd className="text-fg">
                {details.account.holderDisplayName} · {details.account.accountHolderName}
              </dd>
              {details.data.accountNumber && (
                <>
                  <dt className="text-fg-subtle">{t('xRoyalty.accounts.accountNumber')}</dt>
                  <dd className="tabular font-mono text-fg">{details.data.accountNumber}</dd>
                </>
              )}
              {details.data.cardNumber && (
                <>
                  <dt className="text-fg-subtle">{t('xRoyalty.accounts.cardNumber')}</dt>
                  <dd className="tabular font-mono text-fg">{details.data.cardNumber}</dd>
                </>
              )}
              {details.data.mfo && (
                <>
                  <dt className="text-fg-subtle">{t('xRoyalty.accounts.mfo')}</dt>
                  <dd className="tabular font-mono text-fg">{details.data.mfo}</dd>
                </>
              )}
              {details.data.stir && (
                <>
                  <dt className="text-fg-subtle">{t('xRoyalty.accounts.stir')}</dt>
                  <dd className="tabular font-mono text-fg">{details.data.stir}</dd>
                </>
              )}
              <dt className="text-fg-subtle">{t('xRoyalty.accounts.account')}</dt>
              <dd className="text-fg">
                {details.data.bankName ?? details.account.bankName ?? '—'}
              </dd>
            </dl>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        {rejecting && (
          <DialogContent
            title={`${t('xRoyalty.accounts.reject')}: ${rejecting.holderDisplayName}`}
            description={rejecting.accountMasked}
            closeLabel={t('common.close')}
            footer={
              <>
                <Button variant="secondary" onClick={() => setRejecting(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="danger"
                  disabled={!reasonOk || busy !== null}
                  loading={busy === `reject:${rejecting.id}`}
                  onClick={async () => {
                    if (
                      await run(
                        `reject:${rejecting.id}`,
                        () => opsApi().rejectPayoutAccount(rejecting.id, reason.trim()),
                        t('xRoyalty.accounts.rejectedToast'),
                      )
                    )
                      setRejecting(null);
                  }}
                >
                  {t('xRoyalty.accounts.reject')}
                </Button>
              </>
            }
          >
            <Field label={t('xRoyalty.accounts.reason')} hint={t('xRoyalty.accounts.reasonHint')}>
              <Input
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                autoFocus
              />
            </Field>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}
