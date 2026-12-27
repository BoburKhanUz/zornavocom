'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Check, Inbox, MailOpen, Users, X } from 'lucide-react';
import type { MyInvitation } from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Skeleton,
  StatusBadge,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { MyLabelsCard } from '@/components/publisher';
import { useSession } from '@/components/session';
import { useT } from '@/lib/i18n';
import { errorCode, errorMessage, getApi } from '@/lib/api';
import { parseInviteToken, tokenInviteText } from '@/lib/api-gaps';
import { cabinetUrl } from '@/lib/mode';

const PERM_KEYS = ['canUpload', 'canEditProfile', 'canViewRevenue'] as const;

function InvitationCard({
  inv,
  onAccept,
  onDecline,
  declining,
}: {
  inv: MyInvitation;
  onAccept: () => void;
  onDecline: () => void;
  declining: boolean;
}) {
  const { t, locale } = useT();
  return (
    <Card className={inv.status === 'pending' ? 'border-accent/30' : undefined}>
      <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <Avatar name={inv.labelName} size={48} square />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-fg">{inv.labelName}</p>
            <StatusBadge status={inv.status} />
            {inv.type === 'member' && inv.role && (
              <Badge tone="info">{t(`team.roles.${inv.role}`)}</Badge>
            )}
          </div>
          <p className="text-xs text-fg-subtle">
            {t('invitations.invitedAt', { date: formatDate(inv.invitedAt, locale) })}
            {inv.status === 'pending' &&
              ` · ${t('invitationsX.expires', { date: formatDate(inv.expiresAt, locale) })}`}
          </p>
          {inv.message && (
            <p className="mt-3 whitespace-pre-line rounded-lg bg-white/[0.03] p-3 text-sm text-fg-muted">
              {inv.message}
            </p>
          )}
          {inv.type === 'artist' && inv.permissions && (
            <>
              <p className="mt-3 text-sm text-fg-muted">{t('invitations.permissionsTitle')}</p>
              <ul className="mt-1.5 flex flex-wrap gap-2">
                {PERM_KEYS.map((k) => {
                  const on = inv.permissions![k];
                  return (
                    <li
                      key={k}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${on ? 'bg-emerald-500/10 text-emerald-300' : 'bg-white/5 text-fg-subtle line-through'}`}
                    >
                      {on ? <Check className="size-3" /> : <X className="size-3" />}{' '}
                      {t(`perms.${k}`)}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {inv.type === 'member' && inv.role && (
            <p className="mt-3 text-sm text-fg-muted">{t(`team.roleHints.${inv.role}`)}</p>
          )}
        </div>
        {inv.status === 'pending' && (
          <div className="flex gap-2 sm:flex-col">
            <Button className="flex-1" onClick={onAccept}>
              <Check /> {t('invitations.accept')}
            </Button>
            <Button className="flex-1" variant="secondary" loading={declining} onClick={onDecline}>
              {t('invitations.decline')}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function InvitationsInner() {
  const { t } = useT();
  const { mode, ctx, limited } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const token = parseInviteToken(params.get('token'));
  const badToken = params.has('token') && !token;
  const q = useQuery({ queryKey: ['my-invitations'], queryFn: () => api.myInvitations() });
  const [confirm, setConfirm] = useState<MyInvitation | null>(null);
  const [tokenDone, setTokenDone] = useState(false);
  // I-11: havola-taklif kartasi leybl nomini va taklif turini ko'rsatadi ("Sizga taklif yuborildi" o'rniga).
  const preview = useQuery({
    queryKey: ['invitation-token', token],
    queryFn: () => api.previewInvitationToken(token!),
    enabled: !!token && !tokenDone,
    retry: false,
  });

  /** Qabul qilingandan keyin: rollar/kontekst yangilanadi; xodim taklifi — leybl kabinetiga, artist taklifi — artist kabinetiga. */
  const afterAccept = async (inv: MyInvitation) => {
    toast.success(
      inv.type === 'member'
        ? t('invitationsX.joinedTeam', { label: inv.labelName })
        : t('invitations.accepted'),
    );
    setConfirm(null);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['my-invitations'] }),
      qc.invalidateQueries({ queryKey: ['me'] }),
      qc.invalidateQueries({ queryKey: ['studio-context'] }),
    ]);
    const target = inv.type === 'member' ? 'label' : 'artist';
    if (target !== mode || limited)
      window.location.href = cabinetUrl(target, window.location.host, window.location.protocol);
  };
  const onError = (e: unknown) => {
    const code = errorCode(e);
    toast.error(
      code === 'ARTIST_OWNER_REQUIRED' || code === 'ARTIST_REQUIRED'
        ? t('invitationsX.needArtist')
        : errorMessage(t, e),
    );
    // 409 INVITATION_NOT_PENDING: taklif boshqa qurilmada qabul/rad qilingan, bekor qilingan yoki muddati o'tgan —
    // dialog yopiladi va ro'yxat yangilanadi (eskirgan "Qabul qilish" tugmasi qolmaydi).
    if (code === 'INVITATION_NOT_PENDING') {
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ['my-invitations'] });
      void qc.invalidateQueries({ queryKey: ['invitation-token'] });
    }
  };
  const respond = useMutation({
    mutationFn: ({ inv, accept }: { inv: MyInvitation; accept: boolean }) =>
      accept
        ? api.acceptInvitation(inv.id, inv.type === 'artist' ? ctx.artist?.id : undefined)
        : api.declineInvitation(inv.id),
    onSuccess: (inv, v) => {
      if (v.accept) return afterAccept(inv);
      toast.success(t('invitations.declined'));
      void qc.invalidateQueries({ queryKey: ['my-invitations'] });
    },
    onError,
  });
  const byToken = useMutation({
    mutationFn: () => api.acceptInvitationToken(token!, ctx.artist?.id),
    onSuccess: (inv) => {
      setTokenDone(true);
      router.replace('/invitations');
      return afterAccept(inv);
    },
    onError,
  });
  const dismissToken = () => router.replace('/invitations');
  const tokenBody = (inv: MyInvitation | undefined) => {
    const m = tokenInviteText(inv);
    return t(m.key, m.role ? { role: t(`team.roles.${m.role}`) } : undefined);
  };

  const rows = q.data ?? [];
  const artistInvites = rows.filter((i) => i.type === 'artist');
  const teamInvites = rows.filter((i) => i.type === 'member');
  const showArtist = mode === 'artist' || artistInvites.length > 0;

  return (
    <>
      <PageHeader
        title={
          limited
            ? t('invitationsX.title')
            : mode === 'artist'
              ? t('invitations.title')
              : t('invitationsX.title')
        }
        description={t('invitationsX.subtitle')}
      />
      <div className="flex max-w-3xl flex-col gap-6">
        {badToken && <Callout tone="danger">{t('invitationsX.badToken')}</Callout>}
        {token && !tokenDone && (
          <Card className="border-accent/40">
            <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {preview.data ? (
                <Avatar name={preview.data.labelName} size={48} square />
              ) : (
                <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
                  <MailOpen className="size-6" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                {preview.isLoading ? (
                  <Skeleton className="h-10 w-full max-w-sm" />
                ) : (
                  <>
                    <p className="font-semibold text-fg" data-testid="token-title">
                      {preview.data
                        ? t('invitationsX.tokenTitleLabel', { label: preview.data.labelName })
                        : t('invitationsX.tokenTitle')}
                    </p>
                    <p className="mt-1 text-sm text-fg-muted">{tokenBody(preview.data)}</p>
                    {preview.isError && (
                      <p className="mt-2 text-sm text-danger">{errorMessage(t, preview.error)}</p>
                    )}
                  </>
                )}
              </div>
              <div className="flex gap-2 sm:flex-col">
                <Button
                  className="flex-1"
                  disabled={preview.isError}
                  loading={byToken.isPending}
                  onClick={() => byToken.mutate()}
                >
                  <Check /> {t('invitations.accept')}
                </Button>
                <Button className="flex-1" variant="secondary" onClick={dismissToken}>
                  {t('invitationsX.notNow')}
                </Button>
              </div>
            </CardBody>
          </Card>
        )}

        {mode === 'artist' && !limited && <MyLabelsCard />}

        {q.isLoading && <Skeleton className="h-40 rounded-xl" />}
        {q.isError && <Callout tone="danger">{errorMessage(t, q.error)}</Callout>}

        {q.data && showArtist && (
          <section className="flex flex-col gap-3" aria-labelledby="inv-artist">
            <h2 id="inv-artist" className="flex items-center gap-2 text-base font-semibold text-fg">
              <Building2 className="size-4 text-fg-subtle" /> {t('invitationsX.artistSection')}
            </h2>
            {artistInvites.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Inbox />}
                  title={t('invitations.emptyTitle')}
                  description={t('invitations.emptyBody')}
                />
              </Card>
            ) : (
              artistInvites.map((inv) => (
                <InvitationCard
                  key={inv.id}
                  inv={inv}
                  onAccept={() => setConfirm(inv)}
                  onDecline={() => respond.mutate({ inv, accept: false })}
                  declining={
                    respond.isPending &&
                    respond.variables?.inv.id === inv.id &&
                    !respond.variables.accept
                  }
                />
              ))
            )}
            {mode === 'artist' && (
              <Callout tone="info" icon={<Building2 />}>
                {t('invitations.leaveNote')}
              </Callout>
            )}
          </section>
        )}

        {q.data && (teamInvites.length > 0 || mode === 'label' || limited) && (
          <section className="flex flex-col gap-3" aria-labelledby="inv-team">
            <h2 id="inv-team" className="flex items-center gap-2 text-base font-semibold text-fg">
              <Users className="size-4 text-fg-subtle" /> {t('invitationsX.teamSection')}
            </h2>
            {teamInvites.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Users />}
                  title={t('invitationsX.teamEmptyTitle')}
                  description={t('invitationsX.teamEmptyBody')}
                />
              </Card>
            ) : (
              teamInvites.map((inv) => (
                <InvitationCard
                  key={inv.id}
                  inv={inv}
                  onAccept={() => setConfirm(inv)}
                  onDecline={() => respond.mutate({ inv, accept: false })}
                  declining={
                    respond.isPending &&
                    respond.variables?.inv.id === inv.id &&
                    !respond.variables.accept
                  }
                />
              ))
            )}
          </section>
        )}

        {limited && (
          <Card>
            <CardHeader
              title={t('invitationsX.noCabinetTitle')}
              description={t('invitationsX.noCabinetBody')}
            />
            <CardBody>
              <Button variant="secondary" asChild>
                <Link href="/onboarding">{t('denied.apply')}</Link>
              </Button>
            </CardBody>
          </Card>
        )}
      </div>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.type === 'member'
            ? t('invitationsX.teamConfirmTitle', { label: confirm.labelName })
            : t('invitations.acceptConfirmTitle', { label: confirm?.labelName ?? '' })
        }
        description={
          confirm?.type === 'member'
            ? t('invitationsX.teamConfirmBody', {
                role: confirm.role ? t(`team.roles.${confirm.role}`) : '',
              })
            : t('invitations.acceptConfirmBody')
        }
        confirmLabel={t('invitations.accept')}
        cancelLabel={t('common.cancel')}
        danger={false}
        loading={respond.isPending}
        onConfirm={() => confirm && respond.mutate({ inv: confirm, accept: true })}
      />
    </>
  );
}

export default function InvitationsPage() {
  return (
    <Suspense>
      <InvitationsInner />
    </Suspense>
  );
}
