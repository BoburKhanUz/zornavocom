import type { NotificationChannel, NotificationType } from '@prisma/client';
import type { NotificationJob } from '@zornavo/shared';

const asRecord = (v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * `notifications` qatoridan `deliver` vazifasi payloadi (`notificationJobSchema` v1). API (`NotificationsService.notify`)
 * ham, worker (outbox dispatcher, kampaniya, sokin soatlar) ham shu funksiya bilan quradi — bitta kontrakt.
 * `channels` bo'sh — worker kutilayotgan yetkazishlar yoki tur bo'yicha standart kanallarni oladi.
 */
export function notificationJobFromRow(
  n: {
    id: string;
    userId: string;
    type: NotificationType;
    titleKey: string;
    params: unknown;
    data: unknown;
    imageUrl: string | null;
    createdAt: Date;
  },
  channels: readonly NotificationChannel[] = [],
  bodyKey?: string | null,
): NotificationJob {
  return {
    version: 1,
    notificationId: n.id,
    userId: n.userId,
    type: n.type,
    titleKey: n.titleKey,
    bodyKey: bodyKey ?? `${n.titleKey}.body`,
    params: asRecord(n.params),
    data: asRecord(n.data),
    imageUrl: n.imageUrl,
    channels: [...channels],
    createdAt: n.createdAt.toISOString(),
  };
}
