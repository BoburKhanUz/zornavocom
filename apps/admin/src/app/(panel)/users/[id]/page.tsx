'use client';
import { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  Eye,
  KeyRound,
  LogOut,
  ShieldPlus,
  Smartphone,
  Unlock,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DefinitionList,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  formatDate,
  formatDateTime,
  formatNumber,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource, useUpdateRow } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { errorText } from '@/lib/api-ext/error-text';

const DUR = { d1: 1, d7: 7, d30: 30, forever: null } as const;
const REASONS = ['spam', 'abuse', 'fraud', 'copyright', 'other'] as const;
const USER_ROLES = ['listener', 'artist', 'label_owner', 'moderator'] as const;

/** W35: foydalanuvchi 2FA holati va qolgan zaxira kodlar soni (`GET /admin/users/:id` → `mfa`; kodlarning o'zi hech qachon). */
function UserMfaCard({ userId }: { userId: string }) {
  const { t, locale } = useT();
  const api = getApi();
  const q = useQuery({
    queryKey: ['admin-user-mfa', userId],
    queryFn: () => api.userMfa(userId),
    retry: false,
  });
  if (q.isLoading) return <Skeleton className="h-32 rounded-xl" />;
  if (!q.data) return null;
  const m = q.data;
  const low = m.enabled && m.recoveryCodesRemaining === 0;
  return (
    <Card data-testid="user-mfa-card">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <KeyRound className="size-4 text-accent" /> {t('accountSecurity.userMfa')}
          </span>
        }
        action={
          <Badge tone={m.enabled ? 'success' : 'neutral'} dot>
            {m.enabled ? t('accountSecurity.twofaOn') : t('accountSecurity.twofaOff')}
          </Badge>
        }
      />
      <CardBody className="flex flex-col gap-3">
        {m.enabled ? (
          <>
            <DefinitionList
              items={[
                {
                  label: t('accountSecurity.userCodesLeft'),
                  value: (
                    <span className={low ? 'font-semibold text-amber-300' : 'text-fg'}>
                      {m.recoveryCodesRemaining ?? 0}
                    </span>
                  ),
                },
                {
                  label: t('accountSecurity.userCodesGenerated'),
                  value: m.recoveryCodesGeneratedAt
                    ? formatDateTime(m.recoveryCodesGeneratedAt, locale)
                    : t('accountSecurity.userCodesNever'),
                },
              ]}
            />
            <p className="text-xs text-fg-subtle">{t('accountSecurity.userCodesHint')}</p>
          </>
        ) : (
          <p className="text-sm text-fg-muted">{t('accountSecurity.userMfaOff')}</p>
        )}
      </CardBody>
    </Card>
  );
}

/** Faol sessiyalar — API'dan (`GET /admin/users/:id` → `sessions`), avval qattiq yozilgan namuna edi. */
function UserSessionsList({ userId }: { userId: string }) {
  const { t, locale } = useT();
  const api = getApi();
  const q = useQuery({
    queryKey: ['admin-user-sessions', userId],
    queryFn: () => api.userSessions(userId),
    retry: false,
  });
  if (q.isLoading)
    return (
      <div className="p-5">
        <Skeleton className="h-16 rounded-lg" />
      </div>
    );
  if (q.isError) return <p className="px-5 py-4 text-sm text-fg-muted">{errorText(q.error, t)}</p>;
  if (!q.data?.length)
    return <p className="px-5 py-4 text-sm text-fg-muted">{t('common.noResults')}</p>;
  return (
    <ul className="divide-y divide-line">
      {q.data.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
          <Smartphone className="size-4 text-fg-subtle" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-fg">
            {s.deviceName || s.platform || '—'}
          </span>
          <span className="text-fg-subtle">
            {[s.city, formatDateTime(s.lastUsedAt, locale)].filter(Boolean).join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function UserDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useT();
  const { can, startImpersonation } = useSession();
  const router = useRouter();
  const api = getApi();
  const stepUp = useStepUp();
  const q = useResource('users');
  const upd = useUpdateRow('users');
  const u = q.data?.find((x) => x.id === id);
  const [banOpen, setBanOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]>('spam');
  const [dur, setDur] = useState<keyof typeof DUR>('d7');
  const [note, setNote] = useState('');
  const [revoke, setRevoke] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  if (q.isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (!u)
    return (
      <Card>
        <EmptyState
          title={t('common.noResults')}
          action={
            <Button asChild variant="secondary">
              <Link href="/users">{t('common.back')}</Link>
            </Button>
          }
        />
      </Card>
    );
  const manage = can('users.block');
  const ban = async () => {
    const days = DUR[dur];
    const until = days
      ? new Date(Date.now() + days * 86_400_000).toISOString()
      : '2099-12-31T00:00:00.000Z';
    try {
      await api.action('users.ban', { target: u.id, reason, days, note });
    } catch (e) {
      toast.error(errorText(e, t));
      return;
    }
    upd(u.id, { status: 'blocked', blockedUntil: until }, { message: t('users.banned') });
    setBanOpen(false);
  };
  const unban = async () => {
    try {
      await api.action('users.unban', { target: u.id });
    } catch (e) {
      toast.error(errorText(e, t));
      return;
    }
    upd(u.id, { status: 'active', blockedUntil: null }, { message: t('users.unbanned') });
  };
  const viewAs = async () => {
    if (!(await stepUp('users.impersonate'))) return;
    try {
      await api.action('users.impersonate', { target: u.id });
    } catch (e) {
      toast.error(errorText(e, t));
      return;
    }
    startImpersonation({ id: u.id, name: u.name });
    router.push(`/users/${u.id}/view`);
  };
  const revokeSessions = async () => {
    try {
      await api.action('users.revokeSessions', { target: u.id });
      toast.success(t('users.sessionsRevoked'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
    setRevoke(false);
  };
  // Rollar — to'rt ko'z (approval). API super admin qoidalari (SUPER_ADMIN_REQUIRED / LAST_SUPER_ADMIN) xatosi lokalizatsiya qilinadi.
  const saveRoles = async () => {
    if (!(await stepUp('roles.change'))) return;
    try {
      await api.requestApproval('roles.grant', `${u.name}: ${roles.join(', ')}`, {
        userId: u.id,
        roles,
      });
      setRolesOpen(false);
      toast.success(t('rolesPage.saved'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <Link
        href="/users"
        className="mb-3 inline-flex min-h-11 items-center gap-1.5 rounded text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft className="size-4" /> {t('users.title')}
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={u.name} size={44} /> {u.name}
          </span>
        }
        description={`${u.id} · ${t('users.registeredAt', { date: formatDate(u.registeredAt, locale) })}`}
        actions={
          manage &&
          (u.status === 'blocked' ? (
            <Button variant="secondary" onClick={() => void unban()}>
              <Unlock /> {t('users.unblock')}
            </Button>
          ) : (
            <Button variant="danger" onClick={() => setBanOpen(true)}>
              <Ban /> {t('users.ban')}
            </Button>
          ))
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t('users.profile')} action={<StatusBadge status={u.status} />} />
            <CardBody>
              <DefinitionList
                items={(
                  [
                    [t('cols.phone'), u.phone],
                    [t('cols.email'), u.email ?? '—'],
                    [t('cols.region'), u.region],
                    [t('cols.plan'), u.plan === 'free' ? 'Free' : t(`plans.names.${u.plan}`)],
                    [
                      t('cols.roles'),
                      <span key="r" className="flex flex-wrap gap-1">
                        {u.roles.map((r) => (
                          <Badge key={r}>{r}</Badge>
                        ))}
                      </span>,
                    ],
                    [t('cols.streams'), formatNumber(u.streams30d, locale)],
                    [t('cols.lastLogin'), formatDateTime(u.lastSeenAt, locale)],
                    ...(u.blockedUntil
                      ? [
                          [
                            t('cols.status'),
                            t('users.blockedUntil', { date: formatDate(u.blockedUntil, locale) }),
                          ] as [string, string],
                        ]
                      : []),
                  ] as [string, React.ReactNode][]
                ).map(([label, value]) => ({ label, value }))}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={t('users.sessions')}
              action={
                manage && (
                  <Button size="sm" variant="secondary" onClick={() => setRevoke(true)}>
                    <LogOut /> {t('users.revokeSessions')}
                  </Button>
                )
              }
            />
            <UserSessionsList userId={u.id} />
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <UserMfaCard userId={u.id} />
          {can('users.impersonate') && (
            <Card>
              <CardBody className="flex flex-col gap-3">
                <p className="text-sm text-fg-muted">{t('users.readonly')}</p>
                <Button variant="secondary" onClick={() => void viewAs()}>
                  <Eye /> {t('users.viewAs')}
                </Button>
              </CardBody>
            </Card>
          )}
          {can('users.roles') && (
            <Card>
              <CardBody>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setRoles(u.roles);
                    setRolesOpen(true);
                  }}
                >
                  <ShieldPlus /> {t('users.assignRoles')}
                </Button>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
      <Dialog open={banOpen} onOpenChange={setBanOpen}>
        <DialogContent
          title={t('users.banTitle', { name: u.name })}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setBanOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" onClick={() => void ban()}>
                <Ban /> {t('users.ban')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('users.banReason')}>
              <Select
                value={reason}
                onValueChange={(v) => setReason(v as typeof reason)}
                options={REASONS.map((r) => ({ value: r, label: t(`users.banReasons.${r}`) }))}
              />
            </Field>
            <Field label={t('users.banDuration')}>
              <Select
                value={dur}
                onValueChange={(v) => setDur(v as typeof dur)}
                options={(Object.keys(DUR) as (keyof typeof DUR)[]).map((d) => ({
                  value: d,
                  label: t(`users.durations.${d}`),
                }))}
              />
            </Field>
            <Field
              className="sm:col-span-2"
              label={t('cols.note')}
              optionalLabel={reason === 'other' ? undefined : t('common.optional')}
            >
              <Textarea
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={revoke}
        onOpenChange={setRevoke}
        title={t('users.revokeSessions')}
        confirmLabel={t('users.revokeSessions')}
        cancelLabel={t('common.cancel')}
        onConfirm={revokeSessions}
      />
      <Dialog open={rolesOpen} onOpenChange={setRolesOpen}>
        <DialogContent
          title={t('users.assignRoles')}
          description={t('settings.fourEyes')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRolesOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={() => void saveRoles()}>{t('common.save')}</Button>
            </>
          }
        >
          <div className="flex flex-col gap-1">
            {USER_ROLES.map((r) => (
              <label
                key={r}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-white/[0.03]"
              >
                <Checkbox
                  checked={roles.includes(r)}
                  onCheckedChange={(v) =>
                    setRoles((s) => (v ? [...s, r] : s.filter((x) => x !== r)))
                  }
                />{' '}
                <span className="font-mono text-sm text-fg">{r}</span>
              </label>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
