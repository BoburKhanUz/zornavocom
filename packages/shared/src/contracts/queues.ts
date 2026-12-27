/**
 * BullMQ navbatlari kelishuvi (API → worker). Navbat nomi va job payload sxemasi shu yerda — ikkala tomon ham
 * shu sxemalardan foydalanadi. Yangi navbat/job qo'shilsa shu faylga qo'shimcha (additive) yoziladi.
 */
import { z } from 'zod';
import { SEARCH_INDEX_QUEUE } from './discovery';
import { LISTENER_QUEUES } from './listener';

/**
 * Navbatlar ro'yxati. `search-index` payloadi — `searchIndexJobSchema` (contracts/discovery),
 * `privacy` — `privacyJobSchema`, `notifications` — `notificationJobSchema` (contracts/listener).
 * `domain-events` — admin/kontent hodisalari (quyida); worker ularni bildirishnomalarga aylantiradi.
 */
export const QUEUE_NAMES = {
  searchIndex: SEARCH_INDEX_QUEUE,
  notifications: LISTENER_QUEUES.notifications,
  privacy: LISTENER_QUEUES.privacy,
  domainEvents: 'domain-events',
} as const;
export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

/** Bildirishnomalar: obunachilarga yangi reliz; kontent egasiga moderatsiya natijasi va h.k. */
export const DOMAIN_EVENT_KINDS = [
  'release.published',
  'moderation.decided',
  'takedown.applied',
  'takedown.restored',
  'support.replied',
  'partner.application_decided',
] as const;
export const releasePublishedEventSchema = z.object({
  kind: z.literal('release.published'),
  albumId: z.string().uuid().nullable(),
  trackIds: z.array(z.string().uuid()),
  artistIds: z.array(z.string().uuid()),
});
export const moderationDecidedEventSchema = z.object({
  kind: z.literal('moderation.decided'),
  moderationItemId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  decision: z.enum(['approve', 'reject', 'request_changes']),
  targetType: z.string(),
  targetId: z.string().uuid(),
});
export const takedownAppliedEventSchema = z.object({
  kind: z.literal('takedown.applied'),
  claimId: z.string().uuid(),
  targetType: z.string(),
  targetId: z.string().uuid(),
});
export const takedownRestoredEventSchema = z.object({
  kind: z.literal('takedown.restored'),
  claimId: z.string().uuid(),
  targetType: z.string(),
  targetId: z.string().uuid(),
});
/**
 * Xodim javobi. `messageId` (ticket_messages.id) — deterministik jobId (`support-replied-<messageId>`) va bildirishnoma
 * dedupeKey uchun: bir xabar uchun takror qo'yilgan/qayta urinilgan hodisa dublikat bildirishnoma bermaydi.
 * Ixtiyoriy faqat eski (deploy paytida navbatda qolgan) vazifalar uchun — API har doim yuboradi.
 */
export const supportRepliedEventSchema = z.object({
  kind: z.literal('support.replied'),
  ticketId: z.string().uuid(),
  userId: z.string().uuid(),
  messageId: z.string().uuid().optional(),
});
export const partnerApplicationDecidedEventSchema = z.object({
  kind: z.literal('partner.application_decided'),
  applicationId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  approved: z.boolean(),
});
export const domainEventJobSchema = z.discriminatedUnion('kind', [
  releasePublishedEventSchema,
  moderationDecidedEventSchema,
  takedownAppliedEventSchema,
  takedownRestoredEventSchema,
  supportRepliedEventSchema,
  partnerApplicationDecidedEventSchema,
]);
export type DomainEventJob = z.infer<typeof domainEventJobSchema>;
