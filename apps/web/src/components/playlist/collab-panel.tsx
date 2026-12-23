'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, LogOut, RefreshCw, UserMinus, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Section, Switch } from '@/components/settings/controls';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { IconButton } from '@/components/ui/icon-button';
import { Modal } from '@/components/ui/modal';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { useApiErrorText } from '@/lib/api/error-text';
import type { PlaylistDetail } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { formatDate } from '@/lib/utils/format';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

/** Taklif havolasi: `/playlist/:id?collab=<token>` (sayt manzili brauzerdan). */
export const collabInviteUrl = (origin: string, playlistId: string, token: string) =>
  `${origin}/playlist/${encodeURIComponent(playlistId)}?collab=${encodeURIComponent(token)}`;

type Pending =
  { kind: 'remove'; userId: string; name: string } | { kind: 'leave' } | { kind: 'disable' };

/** Hamkorlar oynasi: egasi — yoqish/o'chirish, havola, chiqarish; hamkor — ro'yxat va pleylistdan chiqish. */
export function CollabDialog({
  playlist,
  open,
  onClose,
}: {
  playlist: PlaylistDetail;
  open: boolean;
  onClose(): void;
}) {
  const t = useTranslations('collab');
  const te = useTranslations();
  const errText = useApiErrorText();
  const locale = useLocale();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const isOwner = Boolean(me && playlist.owner?.id === me.id);
  const [pending, setPending] = useState<Pending | null>(null);
  const list = useQuery({
    queryKey: qk.collaborators(playlist.id),
    queryFn: () => api.collab.list(playlist.id),
    enabled: open,
  });
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.collaborators(playlist.id) }),
      qc.invalidateQueries({ queryKey: qk.playlist(playlist.id) }),
      qc.invalidateQueries({ queryKey: qk.playlists }),
    ]);
  const onError = (e: unknown) =>
    toast({ message: errText(e) ?? te('toast.error'), tone: 'error' });

  const toggle = useMutation({
    mutationFn: (on: boolean) => api.collab.setCollaborative(playlist.id, on),
    onSuccess: (_r, on) => {
      toast({ message: on ? t('enabled') : t('disabled') });
      return refresh();
    },
    onError,
  });
  const rotate = useMutation({
    mutationFn: () => api.collab.rotateInvite(playlist.id),
    onSuccess: () => {
      toast({ message: t('linkReset') });
      return refresh();
    },
    onError,
  });

  const collaborative = list.data?.collaborative ?? Boolean(playlist.collaborative);
  const token = list.data?.inviteToken ?? null;

  const copy = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(collabInviteUrl(location.origin, playlist.id, token));
      toast({ message: t('linkCopied') });
    } catch {
      toast({ message: te('toast.error'), tone: 'error' });
    }
  };

  const confirm = async () => {
    if (!pending) return;
    try {
      if (pending.kind === 'disable') {
        await api.collab.setCollaborative(playlist.id, false);
        toast({ message: t('disabled') });
        await refresh();
      } else if (pending.kind === 'remove') {
        await api.collab.remove(playlist.id, pending.userId);
        toast({ message: t('removed', { name: pending.name }) });
        await refresh();
      } else if (me) {
        await api.collab.remove(playlist.id, me.id);
        toast({ message: t('left') });
        await qc.invalidateQueries({ queryKey: qk.playlists });
        onClose();
        router.push('/library');
      }
    } catch (e) {
      onError(e);
    }
  };

  return (
    <>
      <Modal
        open={open && !pending}
        onClose={onClose}
        title={t('title')}
        description={isOwner ? t('ownerHint') : t('collaboratorHint')}
        className="sm:max-w-lg"
      >
        <div className="mt-5 space-y-4" data-testid="collab-dialog">
          {isOwner && (
            <Section title={t('settings')}>
              <Switch
                checked={collaborative}
                onChange={(on) => (on ? toggle.mutate(true) : setPending({ kind: 'disable' }))}
                label={t('toggle')}
                hint={t('toggleHint')}
              />
              {collaborative && token && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void copy()} data-testid="collab-copy">
                    <Copy className="size-4" aria-hidden />
                    {t('copyLink')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={rotate.isPending}
                    onClick={() => rotate.mutate()}
                  >
                    <RefreshCw className="size-4" aria-hidden />
                    {t('resetLink')}
                  </Button>
                </div>
              )}
            </Section>
          )}
          <div>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg-2">
              <Users className="size-4" aria-hidden />
              {t('members')}
            </h3>
            {list.isError ? (
              <ErrorState className="py-6" onRetry={() => void list.refetch()} />
            ) : list.isLoading || !list.data ? (
              <ul aria-busy="true" className="space-y-2">
                {[0, 1].map((i) => (
                  <li key={i} className="skeleton h-12 rounded-lg" />
                ))}
              </ul>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {list.data.owner && (
                  <li className="flex items-center gap-3 py-2.5">
                    <Avatar name={list.data.owner.displayName} />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {list.data.owner.displayName}
                    </span>
                    <span className="text-xs font-semibold text-accent">{t('owner')}</span>
                  </li>
                )}
                {list.data.items.map((c) => (
                  <li key={c.user.id} className="flex items-center gap-3 py-2.5">
                    <Avatar name={c.user.displayName} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.user.displayName}</span>
                      <span className="block text-xs text-fg-3">
                        {t('joined', {
                          date: formatDate(c.addedAt, locale, { day: 'numeric', month: 'short' }),
                        })}
                      </span>
                    </span>
                    {isOwner && (
                      <IconButton
                        label={t('remove', { name: c.user.displayName })}
                        size="sm"
                        onClick={() =>
                          setPending({
                            kind: 'remove',
                            userId: c.user.id,
                            name: c.user.displayName,
                          })
                        }
                      >
                        <UserMinus className="size-[18px]" aria-hidden />
                      </IconButton>
                    )}
                  </li>
                ))}
                {list.data.items.length === 0 && (
                  <li className="py-6 text-center text-sm text-fg-2">
                    {collaborative ? t('emptyShare') : t('emptyOff')}
                  </li>
                )}
              </ul>
            )}
          </div>
          {!isOwner && playlist.isCollaborator && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setPending({ kind: 'leave' })}
            >
              <LogOut className="size-4" aria-hidden />
              {t('leave')}
            </Button>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={confirm}
        title={
          pending?.kind === 'remove'
            ? t('removeTitle', { name: pending.name })
            : pending?.kind === 'leave'
              ? t('leaveTitle')
              : t('disableTitle')
        }
        description={
          pending?.kind === 'remove'
            ? t('removeText')
            : pending?.kind === 'leave'
              ? t('leaveText')
              : t('disableText')
        }
        confirmLabel={
          pending?.kind === 'remove'
            ? t('removeConfirm')
            : pending?.kind === 'leave'
              ? t('leaveConfirm')
              : t('disableConfirm')
        }
      />
    </>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-bold uppercase text-fg-2"
    >
      {name.trim().charAt(0) || '?'}
    </span>
  );
}

/** Taklif havolasi bilan ochilganda: "hamkor bo'lish" banneri. */
export function JoinBanner({ playlist, token }: { playlist: PlaylistDetail; token: string }) {
  const t = useTranslations('collab');
  const te = useTranslations();
  const errText = useApiErrorText();
  const qc = useQueryClient();
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const join = useMutation({
    mutationFn: () => api.collab.join(playlist.id, token),
    onSuccess: async () => {
      toast({ message: t('joinedToast') });
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.playlist(playlist.id) }),
        qc.invalidateQueries({ queryKey: qk.playlists }),
      ]);
      router.replace(`/playlist/${playlist.id}`);
    },
    onError: (e) => toast({ message: errText(e) ?? te('toast.error'), tone: 'error' }),
  });
  return (
    <div
      role="region"
      aria-label={t('inviteTitle')}
      className="mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-accent/30 bg-accent/10 p-4 md:mx-6 lg:mx-8"
      data-testid="collab-join-banner"
    >
      <Users className="size-6 shrink-0 text-accent" aria-hidden />
      <p className="min-w-0 flex-1 text-sm">
        <span className="block font-semibold text-fg">{t('inviteTitle')}</span>
        <span className="text-fg-2">
          {t('inviteText', { name: playlist.owner?.displayName ?? 'Zornavo' })}
        </span>
      </p>
      <Button
        size="sm"
        loading={join.isPending}
        onClick={() => {
          if (!user) {
            useUi.getState().openLogin('library');
            return;
          }
          join.mutate();
        }}
      >
        {t('join')}
      </Button>
    </div>
  );
}
