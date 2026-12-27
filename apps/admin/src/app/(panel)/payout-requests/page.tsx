'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Clock, Eye, Landmark, ShieldCheck, X } from 'lucide-react';
import {
  PAYOUT_REQUEST_FILTERS,
  type AdminPayoutRequest,
  type PayoutRequestFilter,
} from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  Dialog,
  DialogContent,
  Field,
  Input,
  KpiCard,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  formatDateTime,
  formatUzs,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { minorToUzs } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { payoutRequestActions, payoutRequestsApi } from '@/lib/api-ext/payout-requests';
import { useSession } from '@/components/session';

type Prompt = { kind: 'reject' | 'markFailed' | 'markPaid'; request: AdminPayoutRequest } | null;

/**
 * I-1: "Pul yechish so'rovlari" — studio chiqarib olish so'rovlari navbati (docs/PAYOUTS.md).
 * Tasdiqlash — to'rt ko'z (boshqa admin), to'landi/xato/rad — step-up (adminHttp avtomatik so'raydi), barchasi audit'da.
 */
export default function PayoutRequestsPage() {
  const { t, locale } = useT();
  const { me } = useSession();
  const qc = useQueryClient();
  const api = payoutRequestsApi();
  const [filter, setFilter] = useState<PayoutRequestFilter>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['payout-requests', filter], queryFn: () => api.list(filter) });
  const detail = useQuery({
    queryKey: ['payout-request', openId],
    queryFn: () => api.detail(openId!),
    enabled: !!openId,
  });
  const money = (minor: string) => formatUzs(minorToUzs(minor), locale);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['payout-requests'] }),
        qc.invalidateQueries({ queryKey: ['payout-request'] }),
        qc.invalidateQueries({ queryKey: ['res', 'approvals'] }),
      ]);
      return true;
    } catch (e) {
      toast.error(errorText(e, t));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submitPrompt = async () => {
    if (!prompt) return;
    const { kind, request } = prompt;
    const value = text.trim();
    const done = await run(
      `${kind}:${request.id}`,
      () =>
        kind === 'markPaid'
          ? api.markPaid(request.id, value)
          : kind === 'markFailed'
            ? api.markFailed(request.id, value)
            : api.reject(request.id, value),
      t(
        kind === 'markPaid'
          ? 'xPayouts.markedPaid'
          : kind === 'markFailed'
            ? 'xPayouts.markedFailed'
            : 'xPayouts.rejected',
      ),
    );
    if (done) setPrompt(null);
  };

  const actionButtons = (r: AdminPayoutRequest) => {
    const actions = payoutRequestActions(r, me.id);
    return (
      <div className="flex flex-wrap gap-2">
        {actions.includes('approve') && (
          <Button
            size="sm"
            loading={busy === `approve:${r.id}`}
            disabled={busy !== null}
            onClick={() =>
              void run(`approve:${r.id}`, () => api.approve(r.id), t('xPayouts.approvalRequested'))
            }
          >
            <ShieldCheck aria-hidden /> {t('xPayouts.approve')}
          </Button>
        )}
        {actions.includes('confirm') && r.pendingApproval && (
          <Button
            size="sm"
            loading={busy === `confirm:${r.id}`}
            disabled={busy !== null}
            onClick={() =>
              void run(
                `confirm:${r.id}`,
                () => api.confirm(r.pendingApproval!.id),
                t('xPayouts.approved'),
              )
            }
          >
            <CheckCircle2 aria-hidden /> {t('xPayouts.approveSecond')}
          </Button>
        )}
        {actions.includes('awaitingOther') && (
          <Badge tone="warning">{t('xPayouts.ownRequest')}</Badge>
        )}
        {actions.includes('markPaid') && (
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              setText('');
              setPrompt({ kind: 'markPaid', request: r });
            }}
          >
            <CheckCircle2 aria-hidden /> {t('xPayouts.markPaid')}
          </Button>
        )}
        {actions.includes('markFailed') && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onClick={() => {
              setText('');
              setPrompt({ kind: 'markFailed', request: r });
            }}
          >
            <Ban aria-hidden /> {t('xPayouts.markFailed')}
          </Button>
        )}
        {actions.includes('reject') && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => {
              setText('');
              setPrompt({ kind: 'reject', request: r });
            }}
          >
            <X aria-hidden /> {t('xPayouts.reject')}
          </Button>
        )}
      </div>
    );
  };

  const accountBadge = (r: AdminPayoutRequest) =>
    !r.account.current ? (
      <Badge tone="danger">{t('xPayouts.accountReplaced')}</Badge>
    ) : r.account.status === 'verified' ? (
      <Badge tone="success">{t('xPayouts.accountVerified')}</Badge>
    ) : (
      <Badge tone="warning">{t('xPayouts.accountUnverified')}</Badge>
    );
  const statusLabel = (s: AdminPayoutRequest['status']) => (
    <StatusBadge status={s} label={t(`xPayouts.filters.${s}`)} />
  );
  const d = detail.data;
  const valueOk = prompt?.kind === 'markPaid' ? text.trim().length >= 1 : text.trim().length >= 3;

  return (
    <>
      <PageHeader title={t('xPayouts.title')} description={t('xPayouts.subtitle')} />
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Landmark className="size-4 text-fg-subtle" aria-hidden /> {t('xPayouts.title')}
            </span>
          }
          action={
            <div className="w-48">
              <Select
                aria-label={t('xPayouts.filter')}
                value={filter}
                onValueChange={(v) => setFilter(v as PayoutRequestFilter)}
                options={PAYOUT_REQUEST_FILTERS.map((f) => ({
                  value: f,
                  label: t(`xPayouts.filters.${f}`),
                }))}
              />
            </div>
          }
        />
        {list.isLoading ? (
          <div className="p-5">
            <Skeleton className="h-24" />
          </div>
        ) : (
          <ul
            className="mt-3 divide-y divide-line text-sm"
            aria-live="polite"
            data-testid="payout-requests"
          >
            {(list.data ?? []).map((r) => (
              <li key={r.id} className="flex flex-col gap-3 px-5 py-3 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">{r.holderName}</span>
                    <Badge>{t(`xRoyalty.holderTypes.${r.holderType}`)}</Badge>
                    {statusLabel(r.status)}
                    <span className="tabular font-semibold text-fg">{money(r.amountMinor)}</span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-fg-muted">
                    <span className="tabular font-mono tracking-wider">
                      {r.account.accountMasked}
                    </span>{' '}
                    · {r.account.bankName ?? '—'} {accountBadge(r)}
                  </p>
                  <p className="text-xs text-fg-subtle">
                    {t('xPayouts.requestedAt')}: {formatDateTime(r.createdAt, locale)} ·{' '}
                    {t('xPayouts.requestedBy')}: {r.requestedBy.displayName}
                  </p>
                  {r.pendingApproval && (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-warning">
                      <Clock className="size-3.5" aria-hidden />{' '}
                      {t('xPayouts.awaitingSecond', { name: r.pendingApproval.requestedByName })}
                    </p>
                  )}
                  {r.rejectionReason && (r.status === 'rejected' || r.status === 'failed') && (
                    <p className="mt-0.5 text-xs text-danger">
                      {t('xPayouts.reason')}: {r.rejectionReason}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setOpenId(r.id)}>
                    <Eye aria-hidden /> {t('xPayouts.open')}
                  </Button>
                  {actionButtons(r)}
                </div>
              </li>
            ))}
            {list.data && !list.data.length && (
              <li className="px-5 py-4 text-fg-subtle">{t('xPayouts.empty')}</li>
            )}
          </ul>
        )}
      </Card>

      <Dialog open={!!openId} onOpenChange={(o) => !o && setOpenId(null)}>
        {openId && (
          <DialogContent
            title={d ? `${t('xPayouts.details')}: ${d.holderName}` : t('xPayouts.details')}
            description={d ? money(d.amountMinor) : undefined}
            closeLabel={t('common.close')}
            footer={
              d ? (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  {statusLabel(d.status)}
                  {actionButtons(d)}
                </div>
              ) : undefined
            }
          >
            {!d ? (
              <Skeleton className="h-40" />
            ) : (
              <div className="flex flex-col gap-4 text-sm">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-fg-subtle">{t('xPayouts.holder')}</dt>
                  <dd className="text-fg">
                    {d.holderName} · {t(`xRoyalty.holderTypes.${d.holderType}`)}
                  </dd>
                  <dt className="text-fg-subtle">{t('xPayouts.requestedBy')}</dt>
                  <dd className="text-fg">
                    {d.requestedBy.displayName} · {formatDateTime(d.createdAt, locale)}
                  </dd>
                  <dt className="text-fg-subtle">{t('xPayouts.account')}</dt>
                  <dd className="flex flex-wrap items-center gap-2 text-fg">
                    {d.account.accountHolderName} · {d.account.bankName ?? '—'} ·{' '}
                    <span className="tabular font-mono">{d.account.accountMasked}</span>{' '}
                    {accountBadge(d)}
                  </dd>
                  {d.reviewedBy && (
                    <>
                      <dt className="text-fg-subtle">{t('xPayouts.reviewedBy')}</dt>
                      <dd className="text-fg">
                        {d.reviewedBy.displayName}
                        {d.reviewedAt ? ` · ${formatDateTime(d.reviewedAt, locale)}` : ''}
                      </dd>
                    </>
                  )}
                  {d.payout?.externalRef && (
                    <>
                      <dt className="text-fg-subtle">{t('xPayouts.reference')}</dt>
                      <dd className="tabular font-mono text-fg">{d.payout.externalRef}</dd>
                    </>
                  )}
                  {d.payout?.paidAt && (
                    <>
                      <dt className="text-fg-subtle">{t('xPayouts.paidAt')}</dt>
                      <dd className="text-fg">{formatDateTime(d.payout.paidAt, locale)}</dd>
                    </>
                  )}
                  {d.rejectionReason && (
                    <>
                      <dt className="text-fg-subtle">{t('xPayouts.reason')}</dt>
                      <dd className="text-danger">{d.rejectionReason}</dd>
                    </>
                  )}
                </dl>
                {(d.status === 'pending' || d.status === 'approved') &&
                  (d.account.status !== 'verified' || !d.account.current) && (
                    <Callout tone="danger">{t('xPayouts.accountBlocked')}</Callout>
                  )}
                {payoutRequestActions(d, me.id).includes('approve') && (
                  <p className="text-xs text-fg-subtle">{t('xPayouts.approveHint')}</p>
                )}
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                    {t('xPayouts.balance')}
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <KpiCard
                      label={t('xPayouts.available')}
                      value={minorToUzs(d.balance.availableMinor)}
                      format={(v) => formatUzs(v, locale)}
                    />
                    <KpiCard
                      label={t('xPayouts.openRequests')}
                      value={minorToUzs(d.balance.openRequestsMinor)}
                      format={(v) => formatUzs(v, locale)}
                    />
                    <KpiCard
                      label={t('xPayouts.inFlight')}
                      value={minorToUzs(d.balance.inFlightMinor)}
                      format={(v) => formatUzs(v, locale)}
                    />
                    <KpiCard
                      label={t('xPayouts.held')}
                      value={minorToUzs(d.balance.heldMinor)}
                      format={(v) => formatUzs(v, locale)}
                    />
                  </div>
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                    {t('xPayouts.history')}
                  </h3>
                  {d.history.length ? (
                    <ul className="divide-y divide-line rounded-md border border-line">
                      {d.history.map((h) => (
                        <li
                          key={`${h.kind}:${h.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <span className="text-fg-muted">
                            {t(`xPayouts.kinds.${h.kind}`)} · {formatDateTime(h.createdAt, locale)}
                            {h.externalRef ? ` · ${h.externalRef}` : ''}
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="tabular text-fg">{money(h.amountMinor)}</span>
                            <StatusBadge status={h.status} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-fg-subtle">{t('xPayouts.historyEmpty')}</p>
                  )}
                </div>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!prompt} onOpenChange={(o) => !o && setPrompt(null)}>
        {prompt && (
          <DialogContent
            title={`${t(`xPayouts.${prompt.kind}`)}: ${prompt.request.holderName}`}
            description={money(prompt.request.amountMinor)}
            closeLabel={t('common.close')}
            footer={
              <>
                <Button variant="secondary" onClick={() => setPrompt(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant={prompt.kind === 'markPaid' ? 'primary' : 'danger'}
                  disabled={!valueOk || busy !== null}
                  loading={busy === `${prompt.kind}:${prompt.request.id}`}
                  onClick={() => void submitPrompt()}
                >
                  {t(`xPayouts.${prompt.kind}`)}
                </Button>
              </>
            }
          >
            <Field
              label={t(prompt.kind === 'markPaid' ? 'xPayouts.reference' : 'xPayouts.reason')}
              hint={t(
                prompt.kind === 'markPaid' ? 'xPayouts.referenceHint' : 'xPayouts.reasonHint',
              )}
            >
              <Input
                value={text}
                maxLength={prompt.kind === 'markPaid' ? 255 : 500}
                onChange={(e) => setText(e.target.value)}
                autoFocus
              />
            </Field>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
