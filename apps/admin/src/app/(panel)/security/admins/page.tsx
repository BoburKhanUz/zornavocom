'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, RotateCcw, ShieldCheck, ShieldOff, UserMinus, UserPlus } from 'lucide-react';
import { BUILTIN_ADMIN_ROLES, type BuiltinAdminRole } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
  formatRelative,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useInvalidate, useResource } from '@/lib/hooks';
import { opsApi } from '@/lib/api-ext/ops';
import { gapsApi } from '@/lib/api-ext/gaps';
import { OneTimeSecretDialog, type OneTimeSecret } from '@/components/one-time-secret';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { payoutRequestsApi } from '@/lib/api-ext/payout-requests';
import { CheckGroup, EditButton, FormDialog } from '@/components/edit-form';
import { ResourceTable } from '@/components/resource-table';
import type { AdminAccountRow } from '@/lib/mock-data';

export default function AdminsPage() {
  const { t, locale } = useT();
  const { me, can } = useSession();
  const stepUp = useStepUp();
  const invalidate = useInvalidate();
  const roles = useResource('roles');
  // I-2: yagona super admin — ikkinchi adminni qo'shish so'rovini o'zi (step-up, audit 'bootstrap') tasdiqlay oladi.
  const boot = useQuery({
    queryKey: ['approval-bootstrap'],
    queryFn: () => payoutRequestsApi().bootstrap(),
    enabled: can('admins.manage'),
  });
  const [invite, setInvite] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>('');
  const [rolesFor, setRolesFor] = useState<AdminAccountRow | null>(null);
  const [disable, setDisable] = useState<AdminAccountRow | null>(null);
  // Xodim 2FA: bir martalik enrolment tokeni (faqat holatda) va yo'qolgan qurilma uchun tiklash so'rovi.
  const [secret, setSecret] = useState<OneTimeSecret | null>(null);
  const [reset, setReset] = useState<AdminAccountRow | null>(null);
  const [resetReason, setResetReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const issueToken = async (a: AdminAccountRow) => {
    if (!(await stepUp('admins.create'))) return;
    setBusy(a.id);
    try {
      const r = await gapsApi().issueEnrolmentToken(a.id);
      setSecret({ subject: a.displayName, token: r.token, expiresAt: r.expiresAt });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const requestReset = async () => {
    if (!reset || resetReason.trim().length < 10 || !(await stepUp('admins.create'))) return;
    setBusy(reset.id);
    try {
      await gapsApi().requestStaffMfaReset(reset.id, resetReason.trim());
      toast.success(t('xOps.approvalSent'), { description: t('xGaps.staffMfa.resetSent') });
      setReset(null);
      setResetReason('');
      await invalidate('approvals');
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const isPhone = /^\+998\d{9}$/.test(email);
  const emailOk = isPhone || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  // Real API rol UUID'larini qaytaradi; o'rnatilgan rollar uchun tarjima, boshqalari uchun nom.
  const roleLabel = (id: string) => {
    const r = roles.data?.find((x) => x.id === id) as { code?: string; name: string } | undefined;
    const code = r?.code ?? id;
    return (BUILTIN_ADMIN_ROLES as readonly string[]).includes(code)
      ? t(`roles.${code as BuiltinAdminRole}`)
      : (r?.name ?? id);
  };
  // API qoidasi: super adminni faqat super admin o'chira oladi (SUPER_ADMIN_REQUIRED) — boshqalarga tugma ko'rsatilmaydi.
  // `me.roleIds` — rol kodlari (GET /admin/me); jadval qatorlarida — rol id'lari (real API'da UUID).
  const isSuperRole = (id: string) =>
    id === 'super_admin' ||
    (roles.data?.find((x) => x.id === id) as { code?: string } | undefined)?.code === 'super_admin';
  const meSuper = me.roleIds.includes('super_admin');
  const canDisable = (a: AdminAccountRow) => meSuper || !a.roleIds.some(isSuperRole);
  const roleOptions = (roles.data ?? []).map((r) => ({ value: r.id, label: roleLabel(r.id) }));
  const selectedRole =
    role ||
    roleOptions.find((o) => o.label === t('roles.moderator'))?.value ||
    roleOptions[0]?.value ||
    '';
  const sendInvite = async () => {
    if (!(await stepUp('admins.create'))) return;
    try {
      await opsApi().createAdmin({
        ...(isPhone ? { phone: email } : { email }),
        roleIds: [selectedRole],
      });
      setInvite(false);
      setEmail('');
      toast.success(t('admins.invited'), { description: t('xGaps.staffMfa.inviteHint') });
      await invalidate('approvals');
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <PageHeader
        title={t('admins.title')}
        description={t('admins.subtitle')}
        actions={
          can('admins.manage') && (
            <Button onClick={() => setInvite(true)}>
              <UserPlus /> {t('admins.invite')}
            </Button>
          )
        }
      />
      {boot.data?.actions.includes('admins.create') && (
        <Callout tone="warning" title={t('xBootstrap.title')} className="mb-4">
          {t('xBootstrap.body')}{' '}
          <Link href="/security/approvals" className="font-medium underline">
            {t('nav.approvals')}
          </Link>
        </Callout>
      )}
      <ResourceTable
        resource="admins"
        label={t('admins.title')}
        searchText={(a) => `${a.displayName} ${a.email}`}
        columns={[
          {
            id: 'name',
            header: t('cols.name'),
            primary: true,
            sortValue: (a) => a.displayName,
            cell: (a) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">
                  {a.displayName}
                  {a.id === me.id && (
                    <Badge tone="accent" className="ml-2">
                      {t('approvals.own')}
                    </Badge>
                  )}
                </span>
                <span className="text-xs text-fg-subtle">{a.email}</span>
              </span>
            ),
          },
          {
            id: 'roles',
            header: t('cols.roles'),
            cell: (a) => (
              <span className="flex flex-wrap gap-1">
                {a.roleIds.map((r) => (
                  <Badge
                    key={r}
                    tone={roleLabel(r) === t('roles.super_admin') ? 'accent' : 'neutral'}
                  >
                    {roleLabel(r)}
                  </Badge>
                ))}
              </span>
            ),
          },
          {
            id: 'totp',
            header: t('admins.totp'),
            cell: (a) =>
              a.totp ? (
                <ShieldCheck className="size-4 text-emerald-400" aria-label="2FA ✓" />
              ) : (
                <ShieldOff className="size-4 text-red-400" aria-label="2FA ✗" />
              ),
          },
          {
            id: 'login',
            header: t('cols.lastLogin'),
            sortValue: (a) => a.lastLoginAt,
            cell: (a) => (a.lastLoginAt ? formatRelative(a.lastLoginAt, locale) : '—'),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (a) => <StatusBadge status={a.status} />,
          },
        ]}
        rowActions={(a) =>
          (can('admins.manage') || can('roles.manage')) &&
          a.id !== me.id &&
          a.status === 'active' && (
            <span className="flex gap-1">
              {can('roles.manage') && (
                <EditButton
                  title={t('xEdit.admins.roles')}
                  name={a.displayName}
                  onClick={() => setRolesFor(a)}
                />
              )}
              {!can('admins.manage') ? null : a.totp ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t('xGaps.staffMfa.reset')}
                  aria-label={`${t('xGaps.staffMfa.reset')}: ${a.displayName}`}
                  disabled={busy === a.id}
                  onClick={() => {
                    setReset(a);
                    setResetReason('');
                  }}
                >
                  <RotateCcw />
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === a.id}
                  onClick={() => void issueToken(a)}
                >
                  <KeyRound /> {t('xGaps.staffMfa.issue')}
                </Button>
              )}
              {can('admins.manage') && canDisable(a) && (
                <Button
                  size="icon-sm"
                  variant="danger-ghost"
                  title={t('admins.disable')}
                  aria-label={`${t('admins.disable')}: ${a.displayName}`}
                  onClick={() => setDisable(a)}
                >
                  <UserMinus />
                </Button>
              )}
            </span>
          )
        }
      />
      <Dialog open={invite} onOpenChange={setInvite}>
        <DialogContent
          title={t('admins.invite')}
          description={t('settings.fourEyes')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setInvite(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!emailOk || !selectedRole} onClick={() => void sendInvite()}>
                {t('admins.invite')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field
              label={`${t('cols.email')} / ${t('cols.phone')}`}
              hint={t('xSecurity.inviteHint')}
              error={email && !emailOk ? t('validation.email') : undefined}
            >
              <Input
                autoComplete="off"
                value={email}
                placeholder="+998901234567"
                onChange={(e) => setEmail(e.target.value.trim())}
              />
            </Field>
            <Field label={t('cols.role')}>
              <Select value={selectedRole} onValueChange={setRole} options={roleOptions} />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!reset} onOpenChange={(o) => !o && setReset(null)}>
        <DialogContent
          title={`${t('xGaps.staffMfa.resetTitle')}: ${reset?.displayName ?? ''}`}
          description={t('settings.fourEyes')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setReset(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={resetReason.trim().length < 10}
                loading={!!reset && busy === reset.id}
                onClick={() => void requestReset()}
              >
                <RotateCcw /> {t('xGaps.staffMfa.resetSubmit')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Callout tone="warning">{t('xGaps.staffMfa.resetWarning')}</Callout>
            <Field
              label={t('xGaps.common.reason')}
              hint={t('xGaps.staffMfa.reasonHint')}
              error={
                resetReason && resetReason.trim().length < 10
                  ? t('xGaps.common.reasonMin', { n: 10 })
                  : undefined
              }
            >
              <Textarea
                rows={3}
                maxLength={1000}
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
      {rolesFor && (
        <AdminRolesDialog
          key={rolesFor.id}
          admin={rolesFor}
          options={roleOptions}
          onClose={() => setRolesFor(null)}
        />
      )}
      <OneTimeSecretDialog secret={secret} onClose={() => setSecret(null)} />
      <ConfirmDialog
        open={!!disable}
        onOpenChange={(o) => !o && setDisable(null)}
        title={`${t('admins.disable')}: ${disable?.displayName ?? ''}`}
        confirmLabel={t('admins.disable')}
        cancelLabel={t('common.cancel')}
        onConfirm={async () => {
          if (!disable || !(await stepUp('roles.change'))) return;
          try {
            const r = await opsApi().deactivateAdmin(disable.id);
            toast.success(
              r && 'approvalRequired' in r ? t('xOps.approvalSent') : t('admins.disabled'),
            );
            await invalidate('admins');
          } catch (e) {
            toast.error(errorText(e, t));
          }
          setDisable(null);
        }}
      />
    </>
  );
}

/** Xodim rollari: server har doim to'rt ko'z so'rovi ochadi, rollar boshqa admin tasdiqlagach almashadi. */
function AdminRolesDialog({
  admin,
  options,
  onClose,
}: {
  admin: AdminAccountRow;
  options: { value: string; label: string }[];
  onClose: () => void;
}) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [roleIds, setRoleIds] = useState(admin.roleIds);
  const [reason, setReason] = useState('');
  const changed =
    roleIds.length !== admin.roleIds.length || roleIds.some((r) => !admin.roleIds.includes(r));
  const reasonOk = reason.trim().length >= 3;
  const save = async () => {
    const r = await opsApi().setAdminRoles(admin.id, roleIds, reason.trim());
    if (r?.approvalRequired)
      toast.success(t('xOps.approvalSent'), { description: t('xEdit.admins.sent') });
    else toast.success(t('common.saved'));
    await Promise.all([invalidate('admins'), invalidate('approvals')]);
  };
  return (
    <FormDialog
      title={t('xEdit.admins.title', { name: admin.displayName })}
      description={t('settings.fourEyes')}
      valid={changed && roleIds.length > 0 && roleIds.length <= 10 && reasonOk}
      saveLabel={t('xEdit.admins.submit')}
      onSave={save}
      onClose={onClose}
    >
      <CheckGroup
        legend={t('cols.roles')}
        hint={roleIds.length ? undefined : t('xEdit.admins.atLeastOne')}
        options={options}
        value={roleIds}
        onChange={setRoleIds}
      />
      <Field
        label={t('xGaps.common.reason')}
        error={reason && !reasonOk ? t('xGaps.common.reasonMin', { n: 3 }) : undefined}
      >
        <Textarea
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
