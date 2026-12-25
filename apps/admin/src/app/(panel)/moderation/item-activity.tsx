'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Lock, LockOpen } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
  formatDateTime,
  formatRelative,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

const ACTIONS = [
  'approve',
  'reject',
  'request_changes',
  'escalate',
  'takedown',
  'restore',
  'assign',
  'comment',
] as const;
type Action = (typeof ACTIONS)[number];
const isAction = (a: string): a is Action => (ACTIONS as readonly string[]).includes(a);

/**
 * Moderatsiya elementi: ko'rib chiqish qulfi (claim/release — boshqa moderator bir vaqtda qaror qila olmaydi)
 * va qarorlar tarixi (GET /admin/moderation/items/:id/history).
 */
export function ItemActivityCard({
  itemId,
  assignedTo,
  lockedUntil,
}: {
  itemId: string;
  assignedTo?: string | null;
  lockedUntil?: string | null;
}) {
  const { t, locale } = useT();
  const { me } = useSession();
  const qc = useQueryClient();
  const history = useQuery({
    queryKey: ['moderation-history', itemId],
    queryFn: () => gapsApi().moderationHistory(itemId),
  });
  const [lock, setLock] = useState<{ holder: string | null; until: string | null }>({
    holder: assignedTo ?? null,
    until: lockedUntil ?? null,
  });
  const [busy, setBusy] = useState(false);
  useEffect(
    () => setLock({ holder: assignedTo ?? null, until: lockedUntil ?? null }),
    [itemId, assignedTo, lockedUntil],
  );
  const mine = !!lock.holder && (lock.holder === me.id || lock.holder === me.displayName);
  const otherHolds =
    !!lock.holder && !mine && (!lock.until || new Date(lock.until).getTime() > Date.now());
  const claim = async () => {
    setBusy(true);
    try {
      const r = (await gapsApi().claimModeration(itemId)) as
        { assignedTo?: string | null; lockedUntil?: string | null } | undefined;
      setLock({ holder: r?.assignedTo ?? me.displayName, until: r?.lockedUntil ?? null });
      toast.success(t('xGaps.moderation.claimed'));
      await qc.invalidateQueries({ queryKey: ['moderation-history', itemId] });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const release = async () => {
    setBusy(true);
    try {
      await gapsApi().releaseModeration(itemId);
      setLock({ holder: null, until: null });
      toast.success(t('xGaps.moderation.released'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <History className="size-4 text-fg-subtle" /> {t('xGaps.moderation.activity')}
          </span>
        }
        action={
          mine ? (
            <Button size="sm" variant="ghost" loading={busy} onClick={() => void release()}>
              <LockOpen /> {t('xGaps.moderation.release')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              loading={busy}
              disabled={otherHolds}
              onClick={() => void claim()}
            >
              <Lock /> {t('xGaps.moderation.claim')}
            </Button>
          )
        }
      />
      <CardBody className="flex flex-col gap-3">
        <p className="text-sm text-fg-muted" role="status">
          {mine ? (
            <Badge tone="success">
              <Lock className="size-3" />{' '}
              {lock.until
                ? t('xGaps.moderation.youUntil', { at: formatDateTime(lock.until, locale) })
                : t('xGaps.moderation.you')}
            </Badge>
          ) : otherHolds ? (
            <Badge tone="warning">
              <Lock className="size-3" />{' '}
              {t('xGaps.moderation.lockedBy', { name: lock.holder ?? '—' })}
            </Badge>
          ) : (
            t('xGaps.moderation.unlocked')
          )}
        </p>
        {history.isLoading ? (
          <Skeleton className="h-20" />
        ) : !history.data?.length ? (
          <p className="text-sm text-fg-subtle">{t('xGaps.moderation.noHistory')}</p>
        ) : (
          <ol className="relative flex flex-col gap-3 border-l border-line pl-4">
            {history.data.map((h) => (
              <li key={h.id} className="text-sm">
                <span
                  className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border border-line-strong bg-bg-raised"
                  aria-hidden
                />
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="font-medium text-fg">
                    {isAction(h.action) ? t(`xGaps.moderation.actions.${h.action}`) : h.action}
                  </span>
                  <span className="text-xs text-fg-subtle" title={formatDateTime(h.at, locale)}>
                    {formatRelative(h.at, locale)}
                  </span>
                </span>
                <span className="block text-xs text-fg-subtle">
                  {h.moderator ?? t('xGaps.moderation.system')}
                  {h.reason ? ` · ${h.reason}` : ''}
                </span>
                {h.note && (
                  <span className="mt-0.5 block whitespace-pre-wrap break-words text-fg-muted">
                    {h.note}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}
