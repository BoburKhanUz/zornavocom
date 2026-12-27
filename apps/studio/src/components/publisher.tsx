'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Building2, Check, Lock, LogOut, User } from 'lucide-react';
import {
  PUBLISHER_SCOPE_ALL,
  PUBLISHER_SCOPE_INDEPENDENT,
  type ArtistLabelMembership,
  type LabelArtistPermissions,
  type PublisherScope,
} from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Select,
  cn,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { errorMessage, getApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useSession } from './session';

export function useScopeLabel() {
  const { t } = useT();
  const { ctx } = useSession();
  return (scope: PublisherScope | null) =>
    scope === PUBLISHER_SCOPE_ALL
      ? t('publisher.all')
      : scope === null || scope === PUBLISHER_SCOPE_INDEPENDENT
        ? t('publisher.independent')
        : (ctx.artist?.labels.find((m) => m.labelId === scope)?.labelName ?? scope);
}

/** Statistika/daromad uchun nashriyotchi filtri (faqat leyblga a'zo san'atkorlarga ko'rinadi). */
export function PublisherFilter({
  value,
  onChange,
  scopes,
}: {
  value: PublisherScope;
  onChange: (v: PublisherScope) => void;
  scopes: PublisherScope[];
}) {
  const { t } = useT();
  const label = useScopeLabel();
  if (scopes.length <= 2) return null;
  return (
    <div className="w-full sm:w-52">
      <Select
        aria-label={t('publisher.filter')}
        value={value}
        onValueChange={onChange}
        options={scopes.map((s) => ({ value: s, label: label(s) }))}
      />
    </div>
  );
}

export function PublisherBadge({ labelName }: { labelName: string | null }) {
  const { t } = useT();
  return labelName ? (
    <Badge tone="info" className="max-w-full">
      <Building2 className="size-3 shrink-0" /> <span className="truncate">{labelName}</span>
    </Badge>
  ) : (
    <Badge>
      <User className="size-3" /> {t('publisher.independent')}
    </Badge>
  );
}

const PERM_KEYS: (keyof LabelArtistPermissions)[] = [
  'canUpload',
  'canViewRevenue',
  'canEditProfile',
];

function MembershipRow({ m, onLeave }: { m: ArtistLabelMembership; onLeave?: () => void }) {
  const { t, locale } = useT();
  return (
    <li
      className={cn(
        'flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:flex-wrap sm:items-center',
        m.status === 'ended' && 'opacity-60',
      )}
    >
      <div className="flex min-w-[12rem] flex-1 items-center gap-3">
        <Avatar name={m.labelName} size={40} square />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate font-medium text-fg">
            {m.labelName}
            {m.labelVerified && (
              <BadgeCheck
                className="size-4 shrink-0 text-accent"
                aria-label={t('publisher.verified')}
              />
            )}
          </p>
          <p className="text-xs text-fg-subtle">
            {m.status === 'ended'
              ? t('publisher.ended')
              : t('publisher.since', { date: formatDate(m.joinedAt, locale) })}
          </p>
        </div>
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label={m.labelName}>
        {PERM_KEYS.map((k) => {
          const on = m.permissions[k];
          return (
            <li key={k}>
              <Badge tone={on ? 'success' : 'neutral'} className={cn(!on && 'text-fg-subtle')}>
                {on ? <Check className="size-3" /> : <Lock className="size-3" />}{' '}
                {t(`publisher.perms.${k}`)}
                <span className="sr-only">
                  : {on ? t('publisher.allowed') : t('publisher.denied')}
                </span>
              </Badge>
            </li>
          );
        })}
      </ul>
      {onLeave && m.status === 'active' && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start text-fg-muted sm:self-center"
          onClick={onLeave}
        >
          <LogOut /> {t('labelsX.leave')}
        </Button>
      )}
    </li>
  );
}

/** San'atkorning barcha leyblari va har biridagi ruxsatlar. */
export function MyLabelsCard() {
  const { t } = useT();
  const { ctx, user } = useSession();
  const labels = ctx.artist?.labels ?? [];
  const api = getApi();
  const qc = useQueryClient();
  const [leaving, setLeaving] = useState<ArtistLabelMembership | null>(null);
  // Leybldan chiqish — faqat artist profili egasi (API tekshiradi); UI tugmani artist rolida ko'rsatadi.
  const canLeave = user.roles.includes('artist');
  const leave = useMutation({
    mutationFn: (labelId: string) => api.leaveLabel(labelId),
    onSuccess: () => {
      toast.success(t('labelsX.left', { label: leaving?.labelName ?? '' }));
      setLeaving(null);
      void qc.invalidateQueries({ queryKey: ['studio-context'] });
      void qc.invalidateQueries({ queryKey: ['releases'] });
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Building2 className="size-4 text-fg-subtle" /> {t('publisher.labelsTitle')}
          </span>
        }
        description={labels.length ? t('publisher.labelsHint') : undefined}
      />
      <CardBody>
        {labels.length ? (
          <ul className="divide-y divide-line">
            {labels.map((m) => (
              <MembershipRow
                key={m.labelId}
                m={m}
                onLeave={canLeave ? () => setLeaving(m) : undefined}
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">
            {t('publisher.labelsEmpty')}{' '}
            <Link
              href="/invitations"
              className="font-medium text-accent underline-offset-4 hover:underline"
            >
              →
            </Link>
          </p>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!leaving}
        onOpenChange={(o) => !o && setLeaving(null)}
        title={t('labelsX.leaveTitle', { label: leaving?.labelName ?? '' })}
        description={t('labelsX.leaveBody')}
        confirmLabel={t('labelsX.leave')}
        cancelLabel={t('common.cancel')}
        loading={leave.isPending}
        onConfirm={() => leaving && leave.mutate(leaving.labelId)}
      />
    </Card>
  );
}
