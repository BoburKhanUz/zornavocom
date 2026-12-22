'use client';
import { useState } from 'react';
import { ShieldCheck, ShieldOff, UserMinus, UserPlus } from 'lucide-react';
import { BUILTIN_ADMIN_ROLES, type BuiltinAdminRole } from '@zornavo/shared';
import { Badge, Button, ConfirmDialog, Dialog, DialogContent, Field, Input, PageHeader, Select, StatusBadge, formatRelative, toast, useStepUp } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useUpdateRow } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';
import type { AdminAccountRow } from '@/lib/mock-data';

export default function AdminsPage() {
  const { t, locale } = useT();
  const { me, can } = useSession();
  const api = getApi();
  const stepUp = useStepUp();
  const upd = useUpdateRow('admins');
  const [invite, setInvite] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>('moderator');
  const [disable, setDisable] = useState<AdminAccountRow | null>(null);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  return (
    <>
      <PageHeader title={t('admins.title')} description={t('admins.subtitle')} actions={can('admins.manage') && <Button onClick={() => setInvite(true)}><UserPlus /> {t('admins.invite')}</Button>} />
      <ResourceTable
        resource="admins"
        label={t('admins.title')}
        searchText={(a) => `${a.displayName} ${a.email}`}
        columns={[
          { id: 'name', header: t('cols.name'), primary: true, sortValue: (a) => a.displayName, cell: (a) => <span className="flex flex-col"><span className="font-medium text-fg">{a.displayName}{a.id === me.id && <Badge tone="accent" className="ml-2">{t('approvals.own')}</Badge>}</span><span className="text-xs text-fg-subtle">{a.email}</span></span> },
          { id: 'roles', header: t('cols.roles'), cell: (a) => <span className="flex flex-wrap gap-1">{a.roleIds.map((r) => <Badge key={r} tone={r === 'super_admin' ? 'accent' : 'neutral'}>{(BUILTIN_ADMIN_ROLES as readonly string[]).includes(r) ? t(`roles.${r as BuiltinAdminRole}`) : r}</Badge>)}</span> },
          { id: 'totp', header: t('admins.totp'), cell: (a) => (a.totp ? <ShieldCheck className="size-4 text-emerald-400" aria-label="2FA ✓" /> : <ShieldOff className="size-4 text-red-400" aria-label="2FA ✗" />) },
          { id: 'login', header: t('cols.lastLogin'), sortValue: (a) => a.lastLoginAt, cell: (a) => formatRelative(a.lastLoginAt, locale), hideOnMobile: true },
          { id: 'status', header: t('cols.status'), cell: (a) => <StatusBadge status={a.status} /> },
        ]}
        rowActions={(a) => can('admins.manage') && a.id !== me.id && a.status === 'active' && <Button size="sm" variant="danger-ghost" onClick={() => setDisable(a)}><UserMinus /> {t('admins.disable')}</Button>}
      />
      <Dialog open={invite} onOpenChange={setInvite}>
        <DialogContent title={t('admins.invite')} description={t('settings.fourEyes')} closeLabel={t('common.close')} footer={<><Button variant="secondary" onClick={() => setInvite(false)}>{t('common.cancel')}</Button><Button disabled={!emailOk} onClick={async () => { if (!(await stepUp('admins.create'))) return; await api.requestApproval('admins.create', `${email} → ${role}`, { email, role }); setInvite(false); setEmail(''); toast.success(t('admins.invited'), { description: t('settings.fourEyes') }); }}>{t('admins.invite')}</Button></>}>
          <div className="grid gap-4">
            <Field label={t('cols.email')} error={email && !emailOk ? t('validation.email') : undefined}><Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value.trim())} /></Field>
            <Field label={t('cols.role')}><Select value={role} onValueChange={setRole} options={BUILTIN_ADMIN_ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) }))} /></Field>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!disable} onOpenChange={(o) => !o && setDisable(null)} title={`${t('admins.disable')}: ${disable?.displayName ?? ''}`} confirmLabel={t('admins.disable')} cancelLabel={t('common.cancel')} onConfirm={async () => { if (!disable || !(await stepUp('roles.change'))) return; upd(disable.id, { status: 'inactive' }, { message: t('admins.disabled') }); setDisable(null); }} />
    </>
  );
}
