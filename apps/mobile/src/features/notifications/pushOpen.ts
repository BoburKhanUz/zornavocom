import {
  NOTIFICATION_TYPES,
  type ClientNotification,
  type NotificationType,
} from '@zornavo/shared';
import type { QueryClient } from '@tanstack/react-query';
import { logger } from '@/lib/logger';
import { NOTIF_KEYS } from './queries';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Push bosildi: bildirishnomani o'qilgan qilish (best-effort) va tegishli ekranga o'tish; nishon yo'q — inbox. */
export interface PushOpenDeps {
  open: (n: Pick<ClientNotification, 'type' | 'data'>) => boolean;
  markRead: (ids: string[]) => Promise<{ unread: number }>;
  openInbox: () => void;
}

export function handlePushOpen(data: Record<string, unknown>, qc: QueryClient, deps: PushOpenDeps) {
  const id =
    typeof data.notificationId === 'string' && UUID.test(data.notificationId)
      ? data.notificationId
      : null;
  const type = (NOTIFICATION_TYPES as readonly string[]).includes(String(data.type))
    ? (data.type as NotificationType)
    : 'system';
  if (id) {
    void deps
      .markRead([id])
      .then((r) => qc.setQueryData(NOTIF_KEYS.unread, r.unread))
      .catch((e) => logger.warn('push markRead failed', e))
      .finally(() => void qc.invalidateQueries({ queryKey: NOTIF_KEYS.all }));
  }
  if (!deps.open({ type, data })) deps.openInbox();
}
