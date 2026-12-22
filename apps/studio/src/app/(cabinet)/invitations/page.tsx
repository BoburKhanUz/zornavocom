'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Check, Inbox, X } from 'lucide-react';
import type { LabelInvitation } from '@zornavo/shared';
import { Avatar, Button, Callout, Card, CardBody, ConfirmDialog, EmptyState, PageHeader, Skeleton, StatusBadge, formatDate, toast } from '@zornavo/panel-ui';
import { MyLabelsCard } from '@/components/publisher';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';

export default function InvitationsPage() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['invitations'], queryFn: () => api.invitations() });
  const [confirm, setConfirm] = useState<LabelInvitation | null>(null);
  const m = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => api.respondInvitation(id, accept),
    onSuccess: (inv) => {
      toast.success(inv.status === 'accepted' ? t('invitations.accepted') : t('invitations.declined'));
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ['invitations'] });
    },
  });
  const perms = (p: LabelInvitation['permissions']) => (['canUpload', 'canEditProfile', 'canViewRevenue'] as const).map((k) => ({ k, on: p[k] }));
  return (
    <>
      <PageHeader title={t('invitations.title')} description={t('invitations.subtitle')} />
      <div className="mb-6"><MyLabelsCard /></div>
      <div className="flex max-w-3xl flex-col gap-3">
        {q.isLoading && <Skeleton className="h-40 rounded-xl" />}
        {q.data?.length === 0 && (
          <Card>
            <EmptyState icon={<Inbox />} title={t('invitations.emptyTitle')} description={t('invitations.emptyBody')} />
          </Card>
        )}
        {q.data?.map((inv) => (
          <Card key={inv.id} className={inv.status === 'pending' ? 'border-accent/30' : undefined}>
            <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <Avatar name={inv.labelName} size={48} square />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-fg">{inv.labelName}</p>
                  <StatusBadge status={inv.status} />
                </div>
                <p className="text-xs text-fg-subtle">{t('invitations.invitedAt', { date: formatDate(inv.invitedAt, locale) })}</p>
                <p className="mt-3 text-sm text-fg-muted">{t('invitations.permissionsTitle')}</p>
                <ul className="mt-1.5 flex flex-wrap gap-2">
                  {perms(inv.permissions).map(({ k, on }) => (
                    <li key={k} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${on ? 'bg-emerald-500/10 text-emerald-300' : 'bg-white/5 text-fg-subtle line-through'}`}>
                      {on ? <Check className="size-3" /> : <X className="size-3" />} {t(`perms.${k}`)}
                    </li>
                  ))}
                </ul>
              </div>
              {inv.status === 'pending' && (
                <div className="flex gap-2 sm:flex-col">
                  <Button className="flex-1" onClick={() => setConfirm(inv)}>
                    <Check /> {t('invitations.accept')}
                  </Button>
                  <Button className="flex-1" variant="secondary" loading={m.isPending && m.variables?.id === inv.id && !m.variables.accept} onClick={() => m.mutate({ id: inv.id, accept: false })}>
                    {t('invitations.decline')}
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
        ))}
        <Callout tone="info" icon={<Building2 />}>{t('invitations.leaveNote')}</Callout>
      </div>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t('invitations.acceptConfirmTitle', { label: confirm?.labelName ?? '' })}
        description={t('invitations.acceptConfirmBody')}
        confirmLabel={t('invitations.accept')}
        cancelLabel={t('common.cancel')}
        danger={false}
        loading={m.isPending}
        onConfirm={() => confirm && m.mutate({ id: confirm.id, accept: true })}
      />
    </>
  );
}
