'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, Lock, UserMinus, UserPlus } from 'lucide-react';
import { LABEL_MEMBER_ROLES, type LabelMemberRole, type LabelTeamMember } from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  Field,
  PageHeader,
  Select,
  StatusBadge,
  cn,
  formatDate,
  toast,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { SentInvitationsCard, invalidateLabelInvites } from '@/components/sent-invitations';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { PhoneInput, formatUzPhone } from '@/components/phone-input';

export default function TeamPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['team'], queryFn: () => api.team() });
  const manage = can('team.manage');
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<LabelMemberRole>('manager');
  const [err, setErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LabelTeamMember | null>(null);
  const invite = useMutation({
    mutationFn: () => api.inviteMember(`+998${phone}`, role),
    onSuccess: () => {
      toast.success(t('team.invited'));
      setOpen(false);
      setPhone('');
      invalidateLabelInvites(qc, 'member');
    },
  });
  const roleMut = useMutation({
    mutationFn: ({ id, r }: { id: string; r: LabelMemberRole }) => api.updateMemberRole(id, r),
    onSuccess: () => {
      toast.success(t('team.roleUpdated'));
      void qc.invalidateQueries({ queryKey: ['team'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.removeMember(id),
    onSuccess: () => {
      toast.success(t('team.removed', { name: removing?.name ?? '' }));
      setRemoving(null);
      void qc.invalidateQueries({ queryKey: ['team'] });
    },
  });
  const assignable = LABEL_MEMBER_ROLES.filter((r) => r !== 'owner');
  const columns: Column<LabelTeamMember>[] = [
    {
      id: 'name',
      header: t('team.colMember'),
      primary: true,
      sortValue: (m) => m.name,
      cell: (m) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={m.name} size={36} />
          <div className="min-w-0">
            <p className="truncate font-medium text-fg">{m.name}</p>
            <p className="truncate text-xs text-fg-subtle">{m.email ?? m.phone}</p>
          </div>
        </div>
      ),
    },
    {
      id: 'role',
      header: t('team.colRole'),
      sortValue: (m) => m.role,
      cell: (m) =>
        m.role === 'owner' ? (
          <Badge tone="accent">
            <Crown className="size-3" /> {t('team.roles.owner')}
          </Badge>
        ) : manage ? (
          <div className="w-44">
            <Select
              size="sm"
              aria-label={`${m.name}: ${t('team.role')}`}
              value={m.role}
              onValueChange={(r) => roleMut.mutate({ id: m.userId, r: r as LabelMemberRole })}
              options={assignable.map((r) => ({ value: r, label: t(`team.roles.${r}`) }))}
            />
          </div>
        ) : (
          t(`team.roles.${m.role}`)
        ),
    },
    { id: 'status', header: t('team.colStatus'), cell: (m) => <StatusBadge status={m.status} /> },
    {
      id: 'added',
      header: t('team.colAdded'),
      sortValue: (m) => m.addedAt,
      cell: (m) => formatDate(m.addedAt, locale),
      hideOnMobile: true,
    },
  ];
  return (
    <>
      <PageHeader
        title={t('team.title')}
        description={t('team.subtitle')}
        actions={
          manage && (
            <Button onClick={() => setOpen(true)}>
              <UserPlus /> {t('team.invite')}
            </Button>
          )
        }
      />
      {!manage && (
        <Callout tone="info" icon={<Lock />} className="mb-4">
          {t('team.noManage')}
        </Callout>
      )}
      <DataTable
        label={t('team.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(m) => m.userId}
        searchText={(m) => `${m.name} ${m.phone ?? ''} ${m.email ?? ''}`}
        rowActions={(m) =>
          manage && m.role !== 'owner' ? (
            <Button
              variant="danger-ghost"
              size="icon-sm"
              aria-label={`${t('team.remove')}: ${m.name}`}
              onClick={() => setRemoving(m)}
            >
              <UserMinus />
            </Button>
          ) : null
        }
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={t('team.invite')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                loading={invite.isPending}
                onClick={() =>
                  phone.length === 9
                    ? (setErr(null), invite.mutate())
                    : setErr(t('validation.phone'))
                }
              >
                <UserPlus /> {t('team.invite')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field
              label={t('team.phone')}
              error={err ?? undefined}
              hint={phone ? `+998 ${formatUzPhone(phone)}` : undefined}
            >
              <PhoneInput value={phone} onChange={setPhone} />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-fg">{t('team.role')}</legend>
              <div className="flex flex-col gap-2">
                {assignable.map((r) => (
                  <label
                    key={r}
                    className={cn(
                      'flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border p-3',
                      role === r ? 'border-accent bg-accent/[0.06]' : 'border-line-strong',
                    )}
                  >
                    <input
                      type="radio"
                      name="role"
                      checked={role === r}
                      onChange={() => setRole(r)}
                      className="mt-1 accent-[#facc15]"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-fg">
                        {t(`team.roles.${r}`)}
                      </span>
                      <span className="block text-xs text-fg-subtle">
                        {t(`team.roleHints.${r}`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </DialogContent>
      </Dialog>
      <SentInvitationsCard type="member" canRevoke={manage} />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`${t('team.remove')}: ${removing?.name ?? ''}`}
        confirmLabel={t('team.remove')}
        cancelLabel={t('common.cancel')}
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.userId)}
      />
    </>
  );
}
