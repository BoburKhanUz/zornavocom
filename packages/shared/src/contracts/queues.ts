/**
 * BullMQ navbatlari kelishuvi (API → worker). Navbat nomi va job payload sxemasi shu yerda — ikkala tomon ham
 * shu sxemalardan foydalanadi. Yangi navbat/job qo'shilsa shu faylga qo'shimcha (additive) yoziladi.
 */
import { z } from 'zod';

export const QUEUE_NAMES = {
  searchIndex: 'search-index',
  notifications: 'notifications',
  dataExport: 'data-export',
} as const;
export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

/** Qidiruv indeksiga qo'shish/yangilash/o'chirish (Meilisearch). */
export const SEARCH_INDEX_ENTITY_TYPES = ['track', 'album', 'artist', 'playlist', 'video'] as const;
export const searchIndexJobSchema = z.object({
  op: z.enum(['upsert', 'delete']),
  entityType: z.enum(SEARCH_INDEX_ENTITY_TYPES),
  entityIds: z.array(z.string().uuid()).min(1).max(1000),
  reason: z.string().max(64).optional(),
});
export type SearchIndexJob = z.infer<typeof searchIndexJobSchema>;

/** Bildirishnomalar: obunachilarga yangi reliz; kontent egasiga moderatsiya natijasi va h.k. */
export const NOTIFICATION_JOB_KINDS = ['release.published', 'moderation.decided', 'takedown.applied', 'takedown.restored', 'support.replied', 'partner.application_decided'] as const;
export const notificationJobSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('release.published'), albumId: z.string().uuid().nullable(), trackIds: z.array(z.string().uuid()), artistIds: z.array(z.string().uuid()) }),
  z.object({
    kind: z.literal('moderation.decided'),
    moderationItemId: z.string().uuid(),
    userId: z.string().uuid().nullable(),
    decision: z.enum(['approve', 'reject', 'request_changes']),
    targetType: z.string(),
    targetId: z.string().uuid(),
  }),
  z.object({ kind: z.literal('takedown.applied'), claimId: z.string().uuid(), targetType: z.string(), targetId: z.string().uuid() }),
  z.object({ kind: z.literal('takedown.restored'), claimId: z.string().uuid(), targetType: z.string(), targetId: z.string().uuid() }),
  z.object({ kind: z.literal('support.replied'), ticketId: z.string().uuid(), userId: z.string().uuid() }),
  z.object({ kind: z.literal('partner.application_decided'), applicationId: z.string().uuid(), userId: z.string().uuid().nullable(), approved: z.boolean() }),
]);
export type NotificationJob = z.infer<typeof notificationJobSchema>;

/** Maxfiylik: foydalanuvchi ma'lumotlari eksporti (worker arxivni maxfiy bucketga yozadi va data_requests'ni yakunlaydi). */
export const dataExportJobSchema = z.object({ dataRequestId: z.string().uuid(), userId: z.string().uuid() });
export type DataExportJob = z.infer<typeof dataExportJobSchema>;
