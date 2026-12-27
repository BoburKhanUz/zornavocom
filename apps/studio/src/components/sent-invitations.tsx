'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { MailX, Send } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  StatusBadge,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorCode, errorMessage, getApi } from '@/lib/api';
import type { SentInvitation } from '@/lib/api-gaps';

/**
 * Taklif yuborilgach/bekor qilingach yangilanadigan so'rovlar: "Yuborilgan takliflar" va tegishli ro'yxat (roster yoki jamoa).
 * Roster va jamoa sahifalari bir xil kalitlardan foydalanadi — kutilayotgan takliflar soni darhol yangilanadi.
 */
export function labelInviteQueryKeys(type: 'artist' | 'member'): readonly (readonly string[])[] {
  return [['sent-invitations'], [type === 'artist' ? 'roster' : 'team']];
}
export function invalidateLabelInvites(
  qc: Pick<QueryClient, 'invalidateQueries'>,
  type: 'artist' | 'member',
): void {
  for (const queryKey of labelInviteQueryKeys(type))
    void qc.invalidateQueries({ queryKey: [...queryKey] });
}

/** Leybl yuborgan takliflar (artist yoki xodim) va bekor qilish. Bekor qilish: artist — menejer, xodim — egasi (API tekshiradi). */
export function SentInvitationsCard({
  type,
  canRevoke,
}: {
  type: 'artist' | 'member';
  canRevoke: boolean;
}) {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['sent-invitations'], queryFn: () => api.sentInvitations() });
  const [revoking, setRevoking] = useState<SentInvitation | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeInvitation(id),
    onSuccess: () => {
      toast.success(t('invitationsX.revoked'));
      setRevoking(null);
      invalidateLabelInvites(qc, type);
    },
    onError: (e) => {
      toast.error(errorMessage(t, e));
      // 409 INVITATION_NOT_PENDING: taklif allaqachon qabul/rad qilingan — ro'yxat yangilanadi.
      if (errorCode(e) === 'INVITATION_NOT_PENDING') {
        setRevoking(null);
        void qc.invalidateQueries({ queryKey: ['sent-invitations'] });
      }
    },
  });
  const rows = (q.data ?? []).filter((i) => i.type === type);
  const pending = rows.filter((i) => i.status === 'pending');
  const recent = rows.filter((i) => i.status !== 'pending').slice(0, 5);
  if (!q.data || rows.length === 0) return null;
  const who = (i: SentInvitation) =>
    i.phone ??
    i.email ??
    (i.artistId ? t('invitationsX.existingArtist') : t('invitationsX.openLink'));
  const row = (i: SentInvitation) => (
    <li key={i.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">
          {who(i)}
          {i.role && (
            <Badge tone="info" className="ml-2">
              {t(`team.roles.${i.role}`)}
            </Badge>
          )}
        </p>
        <p className="text-xs text-fg-subtle">
          {t('invitations.invitedAt', { date: formatDate(i.createdAt, locale) })}
          {i.status === 'pending' &&
            ` · ${t('invitationsX.expires', { date: formatDate(i.expiresAt, locale) })}`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge status={i.status} />
        {canRevoke && i.status === 'pending' && (
          <Button variant="danger-ghost" size="sm" onClick={() => setRevoking(i)}>
            <MailX /> {t('invitationsX.revoke')}
          </Button>
        )}
      </div>
    </li>
  );
  return (
    <Card className="mt-6">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Send className="size-4 text-fg-subtle" /> {t('invitationsX.sentTitle')}
          </span>
        }
        description={t('invitationsX.sentHint', { count: pending.length })}
      />
      <CardBody className="pt-1">
        <ul className="divide-y divide-line">{[...pending, ...recent].map(row)}</ul>
      </CardBody>
      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={t('invitationsX.revokeTitle', { who: revoking ? who(revoking) : '' })}
        description={t('invitationsX.revokeBody')}
        confirmLabel={t('invitationsX.revoke')}
        cancelLabel={t('common.cancel')}
        loading={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
      />
    </Card>
  );
}
