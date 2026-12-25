'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  BarChart3,
  Copy,
  Link2,
  MoreHorizontal,
  Smartphone,
  Upload,
  UserMinus,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';
import type { LabelArtist, LabelArtistPermissions } from '@zornavo/shared';
import {
  Avatar,
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  StatusBadge,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  formatCompact,
  formatDate,
  toast,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { SentInvitationsCard, invalidateLabelInvites } from '@/components/sent-invitations';
import { errorMessage, getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { PhoneInput } from '@/components/phone-input';
import { ROSTER_PERM_KEYS, rosterArtistHref } from '@/lib/roster';

const PERM_KEYS = ROSTER_PERM_KEYS;

function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [perms, setPerms] = useState<LabelArtistPermissions>({
    canUpload: true,
    canEditProfile: true,
    canViewRevenue: false,
  });
  const [link, setLink] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (p: string | undefined) => api.inviteArtist(p, perms),
    onSuccess: (r, p) => {
      // Telefon va havola taklifi ham "Yuborilgan takliflar" ro'yxatiga tushadi.
      invalidateLabelInvites(qc, 'artist');
      if (p) {
        toast.success(t('roster.invited'));
        onOpenChange(false);
        setPhone('');
      } else setLink(r.inviteUrl);
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const PermToggles = (
    <fieldset className="flex flex-col gap-1 rounded-lg border border-line p-1">
      <legend className="sr-only">{t('roster.colPerms')}</legend>
      {PERM_KEYS.map((k) => (
        <label
          key={k}
          className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-md px-3 hover:bg-white/[0.03]"
        >
          <span>
            <span className="block text-sm font-medium text-fg">{t(`perms.${k}`)}</span>
            <span className="block text-xs text-fg-subtle">{t(`perms.${k}Hint`)}</span>
          </span>
          <Switch
            checked={perms[k]}
            onCheckedChange={(v) => setPerms((p) => ({ ...p, [k]: v }))}
            aria-label={t(`perms.${k}`)}
          />
        </label>
      ))}
    </fieldset>
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setLink(null);
      }}
    >
      <DialogContent title={t('roster.inviteTitle')} closeLabel={t('common.close')}>
        <Tabs defaultValue="sms">
          <TabsList className="grid grid-cols-2">
            <TabsTrigger value="sms" className="justify-center">
              <Smartphone className="size-4" /> {t('roster.inviteByPhone')}
            </TabsTrigger>
            <TabsTrigger value="link" className="justify-center">
              <Link2 className="size-4" /> {t('roster.inviteByLink')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="sms" className="flex flex-col gap-4">
            <Field label={t('roster.phone')} error={err ?? undefined}>
              <PhoneInput value={phone} onChange={setPhone} />
            </Field>
            {PermToggles}
            <Button
              loading={m.isPending}
              onClick={() => {
                if (phone.length !== 9) return setErr(t('validation.phone'));
                setErr(null);
                m.mutate(`+998${phone}`);
              }}
            >
              <UserPlus /> {t('roster.invite')}
            </Button>
          </TabsContent>
          <TabsContent value="link" className="flex flex-col gap-4">
            {PermToggles}
            <p className="text-sm text-fg-muted">{t('roster.linkHint')}</p>
            {link ? (
              <div className="flex gap-2">
                <Input
                  value={link}
                  readOnly
                  aria-label={t('roster.inviteByLink')}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(link);
                    toast.success(t('common.copied'));
                  }}
                >
                  <Copy /> {t('common.copy')}
                </Button>
              </div>
            ) : (
              <Button loading={m.isPending} onClick={() => m.mutate(undefined)}>
                <Link2 /> {t('roster.generateLink')}
              </Button>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

export default function RosterPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const router = useRouter();
  const api = getApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['roster'], queryFn: () => api.roster() });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState<LabelArtist | null>(null);
  const manage = can('roster.manage');

  const permMut = useMutation({
    mutationFn: ({ id, p }: { id: string; p: LabelArtistPermissions }) =>
      api.updateArtistPermissions(id, p),
    onMutate: async ({ id, p }) => {
      const prev = qc.getQueryData<LabelArtist[]>(['roster']);
      qc.setQueryData<LabelArtist[]>(['roster'], (l) =>
        l?.map((a) => (a.artistId === id ? { ...a, permissions: p } : a)),
      );
      return { prev };
    },
    onError: (_e, _v, c) => qc.setQueryData(['roster'], c?.prev),
  });
  const togglePerm = (a: LabelArtist, k: (typeof PERM_KEYS)[number], v: boolean) => {
    const before = a.permissions;
    permMut.mutate({ id: a.artistId, p: { ...before, [k]: v } });
    toast.success(t('roster.permsUpdated'), {
      action: {
        label: t('common.undo'),
        onClick: () => permMut.mutate({ id: a.artistId, p: before }),
      },
    });
  };
  const removeMut = useMutation({
    mutationFn: (id: string) => api.removeArtist(id),
    onSuccess: (_r, id) => {
      const a = q.data?.find((x) => x.artistId === id);
      toast.success(t('roster.removed', { name: a?.name ?? '' }));
      setRemoving(null);
      void qc.invalidateQueries({ queryKey: ['roster'] });
    },
  });

  const columns: Column<LabelArtist>[] = [
    {
      id: 'name',
      header: t('roster.colArtist'),
      primary: true,
      sortValue: (a) => a.name,
      cell: (a) => (
        <Link
          href={rosterArtistHref(a.artistId)}
          className="flex min-w-0 items-center gap-3 rounded-md hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          onClick={(e) => e.stopPropagation()}
          aria-label={t('rosterDetail.open', { name: a.name })}
        >
          <Avatar name={a.name} src={a.avatarUrl} size={36} />
          <span className="flex min-w-0 items-center gap-1 font-medium text-fg">
            <span className="truncate underline-offset-2 hover:underline">{a.name}</span>
            {a.verified && (
              <BadgeCheck
                className="size-4 shrink-0 text-accent"
                aria-label={t('profile.verified')}
              />
            )}
          </span>
        </Link>
      ),
    },
    {
      id: 'listeners',
      header: t('roster.colListeners'),
      align: 'right',
      sortValue: (a) => a.monthlyListeners,
      cell: (a) => (a.monthlyListeners ? formatCompact(a.monthlyListeners, locale) : '—'),
    },
    {
      id: 'releases',
      header: t('roster.colReleases'),
      align: 'right',
      sortValue: (a) => a.releases,
      cell: (a) => a.releases,
      hideOnMobile: true,
    },
    {
      id: 'status',
      header: t('roster.colStatus'),
      sortValue: (a) => a.status,
      cell: (a) => <StatusBadge status={a.status} />,
    },
    {
      id: 'perms',
      header: t('roster.colPerms'),
      cell: (a) => (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          {PERM_KEYS.map((k) => (
            <Tooltip key={k} content={manage ? t(`perms.${k}`) : t('roster.noManage')}>
              <span className="inline-flex items-center gap-1.5">
                <Switch
                  checked={a.permissions[k]}
                  disabled={!manage || a.status !== 'active'}
                  onCheckedChange={(v) => togglePerm(a, k, v)}
                  aria-label={`${a.name}: ${t(`perms.${k}`)}`}
                />
                <span className="text-xs text-fg-subtle sm:hidden xl:inline">
                  {t(`perms.${k}`)}
                </span>
              </span>
            </Tooltip>
          ))}
        </div>
      ),
    },
    {
      id: 'joined',
      header: t('roster.colJoined'),
      sortValue: (a) => a.joinedAt,
      cell: (a) => formatDate(a.joinedAt, locale),
      hideOnMobile: true,
    },
  ];

  return (
    <>
      <PageHeader
        title={t('roster.title')}
        description={t('roster.subtitle')}
        actions={
          manage && (
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus /> {t('roster.invite')}
            </Button>
          )
        }
      />
      <DataTable
        label={t('roster.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(a) => a.artistId}
        onRowClick={(a) => router.push(rosterArtistHref(a.artistId))}
        searchText={(a) => a.name}
        storageKey="studio-roster"
        initialSort={{ id: 'listeners', dir: 'desc' }}
        filters={[
          {
            id: 'status',
            label: t('roster.colStatus'),
            options: ['active', 'invited'].map((s) => ({
              value: s,
              label: t(`status.${s as 'active'}`),
            })),
            predicate: (a, v) => a.status === v,
          },
        ]}
        empty={
          <EmptyState
            icon={<Users />}
            title={t('roster.emptyTitle')}
            description={t('roster.emptyBody')}
            action={
              manage && (
                <Button onClick={() => setInviteOpen(true)}>
                  <UserPlus /> {t('roster.invite')}
                </Button>
              )
            }
          />
        }
        rowActions={(a) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${t('common.actions')}: ${a.name}`}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem asChild>
                <Link href={rosterArtistHref(a.artistId)}>
                  <UserRound /> {t('rosterDetail.open', { name: a.name })}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/?artist=${a.artistId}`}>
                  <BarChart3 /> {t('roster.viewStats')}
                </Link>
              </DropdownMenuItem>
              {can('release.uploadOnBehalf') && (
                <DropdownMenuItem asChild>
                  <Link href={`/releases/new?artist=${a.artistId}`}>
                    <Upload /> {t('roster.uploadFor')}
                  </Link>
                </DropdownMenuItem>
              )}
              {manage && a.status === 'active' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem danger onSelect={() => setRemoving(a)}>
                    <UserMinus /> {t('roster.remove')}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />
      <SentInvitationsCard type="artist" canRevoke={manage} />
      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('roster.removeTitle', { name: removing?.name ?? '' })}
        description={t('roster.removeBody')}
        confirmLabel={t('roster.remove')}
        cancelLabel={t('common.cancel')}
        loading={removeMut.isPending}
        onConfirm={() => removing && removeMut.mutate(removing.artistId)}
      />
    </>
  );
}
