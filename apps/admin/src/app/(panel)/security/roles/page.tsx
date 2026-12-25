'use client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Lock, Plus, Save } from 'lucide-react';
import { ADMIN_PERMISSIONS, type AdminPermission, type AdminRole } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useInvalidate, useResource } from '@/lib/hooks';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

export default function RolesPage() {
  const { t } = useT();
  const { can } = useSession();
  const stepUp = useStepUp();
  const invalidate = useInvalidate();
  const q = useResource('roles');
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ name: '', description: '' });
  useEffect(() => {
    if (q.data) setRoles(q.data);
  }, [q.data]);
  const groups = useMemo(() => {
    const m = new Map<string, AdminPermission[]>();
    for (const p of ADMIN_PERMISSIONS) {
      const g = p.split('.')[0]!;
      m.set(g, [...(m.get(g) ?? []), p]);
    }
    return [...m.entries()];
  }, []);
  const changes = roles.reduce((n, r) => {
    const o = q.data?.find((x) => x.id === r.id);
    if (!o) return n + 1;
    return (
      n +
      r.permissions.filter((p) => !o.permissions.includes(p)).length +
      o.permissions.filter((p) => !r.permissions.includes(p)).length
    );
  }, 0);
  const editable = can('roles.manage');
  const toggle = (rid: string, p: AdminPermission) =>
    setRoles((l) =>
      l.map((r) =>
        r.id === rid
          ? {
              ...r,
              permissions: r.permissions.includes(p)
                ? r.permissions.filter((x) => x !== p)
                : [...r.permissions, p],
            }
          : r,
      ),
    );
  /**
   * Yangi rol darhol yaratiladi; a'zolari bor rolga ruxsat qo'shish to'rt ko'z (202 → tasdiqlashlar),
   * ruxsatni olib tashlash yoki a'zosiz rolni o'zgartirish darhol qo'llanadi (API qaror qiladi).
   */
  const save = async () => {
    if (!(await stepUp('roles.change'))) return;
    let pending = 0;
    try {
      for (const r of roles) {
        if (r.builtin) continue;
        const o = q.data?.find((x) => x.id === r.id);
        if (!o) {
          await opsApi().createRole({
            name: r.name,
            description: r.description,
            permissions: r.permissions,
          });
          continue;
        }
        const same =
          o.permissions.length === r.permissions.length &&
          r.permissions.every((p) => o.permissions.includes(p));
        if (same) continue;
        const res = await opsApi().updateRole(r.id, { permissions: r.permissions });
        if (res && typeof res === 'object' && 'approvalRequest' in res) pending++;
      }
      toast.success(
        t('rolesPage.saved'),
        pending ? { description: t('settings.fourEyes') } : undefined,
      );
    } catch (e) {
      toast.error(errorText(e, t));
    }
    await Promise.all([invalidate('roles'), invalidate('approvals')]);
  };
  return (
    <>
      <PageHeader
        title={t('rolesPage.title')}
        description={t('rolesPage.subtitle')}
        actions={
          editable && (
            <>
              <Button variant="secondary" onClick={() => setOpen(true)}>
                <Plus /> {t('rolesPage.newRole')}
              </Button>
              <Button disabled={!changes} onClick={() => void save()}>
                <Save /> {t('common.save')}
                {changes > 0 && ` (${changes})`}
              </Button>
            </>
          )
        }
      />
      <Card className="overflow-auto max-h-[calc(100dvh-14rem)]">
        {q.isLoading ? (
          <Skeleton className="m-4 h-96" />
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className="sticky top-0 z-10 bg-bg-raised">
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 bg-bg-raised px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-fg-subtle"
                >
                  {t('rolesPage.permission')}
                </th>
                {roles.map((r) => (
                  <th key={r.id} scope="col" className="px-3 py-3 text-center align-bottom">
                    <span className="flex flex-col items-center gap-1">
                      <span className="font-semibold text-fg">{r.name}</span>
                      <span className="text-[11px] font-normal text-fg-subtle">
                        {t('rolesPage.members', { count: r.memberCount })}
                      </span>
                      {r.builtin && (
                        <Badge className="gap-1 text-[10px]">
                          <Lock className="size-3" /> {t('rolesPage.builtin')}
                        </Badge>
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(([g, perms]) => (
                <Fragment key={g}>
                  <tr>
                    <th
                      colSpan={roles.length + 1}
                      scope="colgroup"
                      className="sticky left-0 bg-white/[0.02] px-4 py-2 text-left font-mono text-xs font-semibold text-fg-muted"
                    >
                      {g}.*
                    </th>
                  </tr>
                  {perms.map((p) => (
                    <tr key={p} className="border-t border-line hover:bg-white/[0.02]">
                      <th
                        scope="row"
                        className="sticky left-0 bg-bg-raised px-4 py-1.5 text-left font-normal"
                      >
                        <span className="block text-fg">{t(`perms.${p}`)}</span>
                        <span className="font-mono text-[11px] text-fg-subtle">{p}</span>
                      </th>
                      {roles.map((r) => (
                        <td key={r.id} className="px-3 py-1.5 text-center">
                          <span className="inline-flex size-11 items-center justify-center">
                            <Checkbox
                              checked={r.permissions.includes(p)}
                              disabled={r.builtin || !editable}
                              onCheckedChange={() => toggle(r.id, p)}
                              aria-label={`${r.name}: ${t(`perms.${p}`)}`}
                            />
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={t('rolesPage.newRole')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                disabled={draft.name.trim().length < 3}
                onClick={() => {
                  setRoles((l) => [
                    ...l,
                    {
                      id: `custom_${Date.now()}`,
                      name: draft.name.trim(),
                      description: draft.description.trim(),
                      builtin: false,
                      permissions: ['dashboard.view'],
                      memberCount: 0,
                    },
                  ]);
                  setDraft({ name: '', description: '' });
                  setOpen(false);
                }}
              >
                {t('common.create')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field label={t('rolesPage.roleName')}>
              <Input
                value={draft.name}
                maxLength={40}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <Field label={t('cols.description')} optionalLabel={t('common.optional')}>
              <Textarea
                rows={2}
                maxLength={200}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
