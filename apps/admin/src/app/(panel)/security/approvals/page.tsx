'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import type { ApprovalRequest } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  PageHeader,
  StatusBadge,
  Tooltip,
  formatRelative,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { canApproveRequest } from '@/lib/permissions';
import { useResource } from '@/lib/hooks';
import { errorCode } from '@/lib/errors';
import { errorText } from '@/lib/api-ext/error-text';
import { ADMIN_ACCOUNTS } from '@/lib/mock-data';
import { useSession } from '@/components/session';
import { payoutRequestsApi } from '@/lib/api-ext/payout-requests';
import { ResourceTable } from '@/components/resource-table';
import { OneTimeSecretDialog, type OneTimeSecret } from '@/components/one-time-secret';

export default function ApprovalsPage() {
  const { t, locale } = useT();
  const { me } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const admins = useResource('admins');
  // I-2: yagona super admin bootstrap'i — o'z admins.create / roles.grant so'rovini step-up bilan tasdiqlash.
  const boot = useQuery({
    queryKey: ['approval-bootstrap'],
    queryFn: () => payoutRequestsApi().bootstrap(),
  });
  const bootstrapOwn = (r: ApprovalRequest) =>
    r.status === 'pending' && r.requestedBy === me.id && !!boot.data?.actions.includes(r.action);
  // Bir martalik xodim 2FA tokeni (admins.create / staff.mfa_reset tasdig'i) — faqat komponent holatida.
  const [secret, setSecret] = useState<OneTimeSecret | null>(null);
  const who = (id: string | null) =>
    id
      ? (admins.data?.find((a) => a.id === id)?.displayName ??
        ADMIN_ACCOUNTS.find((a) => a.id === id)?.displayName ??
        id.slice(0, 8))
      : '—';
  const decide = async (r: ApprovalRequest, ok: boolean) => {
    if (!(await stepUp(r.action === 'royalties.approve' ? 'royalties.approve' : 'roles.change')))
      return;
    try {
      const { enrolment, ...res } = await api.decideApproval(r.id, ok);
      // Token keshga tushmaydi: ro'yxatga faqat so'rov holati yoziladi.
      qc.setQueryData<ApprovalRequest[]>(['res', 'approvals'], (l) =>
        l?.map((x) => (x.id === res.id ? res : x)),
      );
      toast.success(ok ? t('approvals.approvedMsg') : t('approvals.rejectedMsg'));
      if (enrolment)
        setSecret({ subject: r.summary, token: enrolment.token, expiresAt: enrolment.expiresAt });
      if (ok && (r.action === 'admins.create' || r.action === 'staff.mfa_reset'))
        void qc.invalidateQueries({ queryKey: ['res', 'admins'] });
      if (ok && bootstrapOwn(r)) void qc.invalidateQueries({ queryKey: ['approval-bootstrap'] });
    } catch (e) {
      toast.error(errorCode(e) === 'FOUR_EYES_SELF' ? t('royalties.ownRequest') : errorText(e, t));
    }
  };
  return (
    <>
      <PageHeader title={t('approvals.title')} description={t('approvals.subtitle')} />
      {boot.data?.active && (
        <Callout tone="warning" title={t('xBootstrap.title')} className="mb-4">
          {t('xBootstrap.body')}
        </Callout>
      )}
      <ResourceTable
        resource="approvals"
        label={t('approvals.title')}
        searchText={(r) => r.summary}
        initialSort={{ id: 'at', dir: 'desc' }}
        filters={[
          {
            id: 'status',
            label: t('cols.status'),
            options: ['pending', 'approved', 'rejected'].map((s) => ({
              value: s,
              label: t(`status.${s as 'pending'}`),
            })),
            predicate: (r, v) => r.status === v,
          },
        ]}
        columns={[
          {
            id: 'action',
            header: t('cols.action'),
            cell: (r) => (
              <Badge tone="info">
                {t(`approvals.actions.${r.action.replace('.', '_') as 'roles_grant'}`)}
              </Badge>
            ),
          },
          {
            id: 'summary',
            header: t('cols.description'),
            primary: true,
            cell: (r) => (
              <span className="inline-flex flex-wrap items-center gap-2 text-fg">
                {r.summary}
                {r.bootstrap && <Badge tone="warning">{t('xBootstrap.badge')}</Badge>}
              </span>
            ),
          },
          {
            id: 'by',
            header: t('cols.requestedBy'),
            cell: (r) => (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                {who(r.requestedBy)}
                {r.requestedBy === me.id && <Badge tone="accent">{t('approvals.own')}</Badge>}
              </span>
            ),
          },
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (r) => r.requestedAt,
            cell: (r) => formatRelative(r.requestedAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'dec',
            header: t('cols.decidedBy'),
            cell: (r) => who(r.decidedBy),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (r) => <StatusBadge status={r.status} />,
          },
        ]}
        rowActions={(r) =>
          r.status === 'pending' &&
          (bootstrapOwn(r) ? (
            <span className="flex gap-1">
              <Button size="sm" variant="secondary" onClick={() => void decide(r, true)}>
                <Check /> {t('xBootstrap.approveOwn')}
              </Button>
            </span>
          ) : canApproveRequest(me, r) ? (
            <span className="flex gap-1">
              <Button size="sm" onClick={() => void decide(r, true)}>
                <Check /> {t('approvals.approve')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void decide(r, false)}>
                <X /> {t('approvals.reject')}
              </Button>
            </span>
          ) : (
            <Tooltip content={t('royalties.ownRequest')}>
              <span>
                <Button size="sm" variant="ghost" disabled>
                  {t('approvals.approve')}
                </Button>
              </span>
            </Tooltip>
          ))
        }
      />
      <OneTimeSecretDialog secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}
