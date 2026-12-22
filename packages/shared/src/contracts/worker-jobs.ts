import { z } from 'zod';
import { NOTIFICATION_CHANNELS, NOTIFICATION_TYPES } from '../domain-enums';
import { LOCALES } from '../enums';

/**
 * Fon vazifalari (BullMQ) kontrakti: navbat nomlari va har bir vazifa (job) uchun Zod payload sxemalari.
 * Ishlab chiqaruvchi (API) ham, iste'molchi (apps/worker) ham shu sxemalardan foydalanadi:
 *
 *   import { Queue } from 'bullmq';
 *   import { QUEUES, JOBS, jobPayloadSchemas, defaultJobId } from '@zornavo/shared';
 *   const q = new Queue(QUEUES.mediaProcessing, { connection });
 *   const data = jobPayloadSchemas[JOBS.processAsset].parse({ assetId });
 *   await q.add(JOBS.processAsset, data, { jobId: defaultJobId(JOBS.processAsset, data) });
 *
 * Qoidalar:
 * - Payload'da faqat ID'lar va kichik parametrlar; shaxsiy ma'lumot (telefon, email, matn) YO'Q — ular navbatda
 *   (Redis) saqlanadi va loglarga tushishi mumkin. Worker kerakli ma'lumotni DB'dan o'qiydi.
 * - Har bir vazifa idempotent: bir xil `jobId` bilan qayta qo'shish dublikat yaratmaydi, qayta bajarish natijani
 *   buzmaydi.
 * - Fayl ADDITIVE: boshqa jamoalar yangi navbat/vazifa qo'shishi mumkin, mavjudlarini o'zgartirmang.
 */

/** BullMQ navbat nomlari (`:` ishlatilmaydi — BullMQ kalit ajratuvchisi). */
export const QUEUES = {
  mediaProcessing: 'media-processing',
  searchIndex: 'search-index',
  notifications: 'notifications',
  royalty: 'royalty',
  billing: 'billing',
  maintenance: 'maintenance',
  privacy: 'privacy',
  /** Barcha urinishlari tugagan vazifalar (dead-letter). Admin/ops ko'rib chiqadi va qayta yuboradi. */
  deadLetter: 'dead-letter',
} as const;
export type WorkerQueueName = (typeof QUEUES)[keyof typeof QUEUES];
export const WORKER_QUEUE_LIST = Object.values(QUEUES) as WorkerQueueName[];

/** Vazifa nomlari (navbat ichida `job.name`). */
export const JOBS = {
  // media-processing
  processAsset: 'process-asset',
  generateRingtone: 'generate-ringtone',
  // search-index
  indexEntity: 'index-entity',
  reindexAll: 'reindex-all',
  syncChanged: 'sync-changed',
  // notifications
  deliverNotification: 'deliver-notification',
  createNotification: 'create-notification',
  releaseFanout: 'release-fanout',
  releaseFanoutChunk: 'release-fanout-chunk',
  pushReceipts: 'push-receipts',
  sendCampaign: 'send-campaign',
  // royalty
  royaltyCalculate: 'royalty-calculate',
  // billing
  billingRenewals: 'billing-renewals',
  billingReminders: 'billing-reminders',
  billingExpire: 'billing-expire',
  // maintenance (stats, cron)
  dispatchOutbox: 'dispatch-outbox',
  aggregateDailyStats: 'aggregate-daily-stats',
  chartSnapshot: 'chart-snapshot',
  recommendationsNightly: 'recommendations-nightly',
  ensurePartitions: 'ensure-partitions',
  retention: 'retention',
  expireDownloads: 'expire-downloads',
  staleUploadsGc: 'stale-uploads-gc',
  // privacy
  dataExport: 'data-export',
  accountDeletion: 'account-deletion',
  contractPdf: 'contract-pdf',
  // dead-letter
  deadLetter: 'dead-letter',
} as const;
export type JobName = (typeof JOBS)[keyof typeof JOBS];

const uuid = z.string().uuid();
/** YYYY-MM-DD (UTC kun). */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const locale = z.enum(LOCALES);

// ---------------------------------------------------------------- media-processing
export const processAssetJobSchema = z.object({
  assetId: uuid,
  /** true — `ready` bo'lsa ham qayta ishlash (masalan transkod sozlamalari o'zgarganda). */
  force: z.boolean().optional(),
});
export const generateRingtoneJobSchema = z.object({ ringtoneId: uuid });

// ---------------------------------------------------------------- search-index
export const SEARCH_ENTITY_TYPES = ['track', 'album', 'artist', 'playlist', 'label', 'video'] as const;
export type SearchEntityType = (typeof SEARCH_ENTITY_TYPES)[number];
export const indexEntityJobSchema = z.object({
  entityType: z.enum(SEARCH_ENTITY_TYPES),
  entityId: uuid,
  /** upsert — DB'dagi joriy holat bo'yicha (nashr etilmagan/o'chirilgan bo'lsa indeksdan olib tashlanadi). */
  op: z.enum(['upsert', 'delete']).default('upsert'),
});
export const reindexAllJobSchema = z.object({ entityTypes: z.array(z.enum(SEARCH_ENTITY_TYPES)).min(1).optional() });
export const syncChangedJobSchema = z.object({}).strict();

// ---------------------------------------------------------------- notifications
/** Mavjud `notifications` qatorini kanallar bo'yicha yetkazish (outbox: API qator yozadi, worker yuboradi). */
export const deliverNotificationJobSchema = z.object({
  notificationId: uuid,
  /** Bo'sh — foydalanuvchi sozlamalari bo'yicha barcha kanallar. */
  channels: z.array(z.enum(NOTIFICATION_CHANNELS)).optional(),
});
/** Bitta foydalanuvchiga bildirishnoma yaratish va yetkazish (tranzaksion: to'lov, moderatsiya natijasi ...). */
export const createNotificationJobSchema = z.object({
  userId: uuid,
  type: z.enum(NOTIFICATION_TYPES),
  /** i18n kaliti (`notifications.<...>`), matn worker shablonlaridan olinadi. */
  titleKey: z.string().min(1).max(120),
  /** Shablon parametrlari (masalan reliz nomi). Shaxsiy ma'lumot qo'ymang. */
  params: z.record(z.string(), z.union([z.string().max(300), z.number()])).optional(),
  /** Ilova ichidagi havola: {"route": "/album/<id>"} va h.k. */
  data: z.record(z.string(), z.string().max(500)).optional(),
  imageUrl: z.string().url().max(500).optional(),
  channels: z.array(z.enum(NOTIFICATION_CHANNELS)).optional(),
  /** Idempotentlik kaliti: bir xil kalit bilan ikkinchi marta yaratilmaydi. */
  dedupeKey: z.string().min(1).max(200),
});
export const releaseFanoutJobSchema = z.object({
  /** Albom (reliz) yoki yakka trek. */
  targetType: z.enum(['album', 'track']),
  targetId: uuid,
});
export const releaseFanoutChunkJobSchema = releaseFanoutJobSchema.extend({
  artistId: uuid,
  /** Keyset pagination: shu userId dan keyingi obunachilar. */
  afterUserId: uuid.nullable(),
  chunkSize: z.number().int().min(1).max(5000),
});
export const pushReceiptsJobSchema = z.object({ deliveryIds: z.array(uuid).min(1).max(1000) });
export const sendCampaignJobSchema = z.object({ campaignId: uuid, afterUserId: uuid.nullable().optional() });

// ---------------------------------------------------------------- royalty / billing
export const royaltyCalculateJobSchema = z.object({
  periodId: uuid.optional(),
  /** Davr oyining boshi (YYYY-MM-01). periodId bo'lmasa — o'tgan oy. */
  month: isoDate.optional(),
  /** Qayta hisoblash (yangi run). */
  rerun: z.boolean().optional(),
  requestedById: uuid.optional(),
});
export const billingRenewalsJobSchema = z.object({ now: z.string().datetime().optional() });
export const billingRemindersJobSchema = z.object({ now: z.string().datetime().optional() });
export const billingExpireJobSchema = z.object({ now: z.string().datetime().optional() });

// ---------------------------------------------------------------- maintenance
export const dispatchOutboxJobSchema = z.object({}).strict();
export const aggregateDailyStatsJobSchema = z.object({
  /** Qaysi kun (UTC). Bo'sh — kecha. */
  date: isoDate.optional(),
});
export const chartSnapshotJobSchema = z.object({
  period: z.enum(['daily', 'weekly', 'monthly']),
  /** Davr oxiri (shu kun kiradi). Bo'sh — kecha. */
  date: isoDate.optional(),
});
export const recommendationsNightlyJobSchema = z.object({ date: isoDate.optional() });
export const ensurePartitionsJobSchema = z.object({ monthsAhead: z.number().int().min(1).max(36).default(12) });
export const retentionJobSchema = z.object({ dryRun: z.boolean().optional() });
export const expireDownloadsJobSchema = z.object({}).strict();
export const staleUploadsGcJobSchema = z.object({ dryRun: z.boolean().optional() });

// ---------------------------------------------------------------- privacy
export const workerDataExportJobSchema = z.object({ dataRequestId: uuid });
export const accountDeletionJobSchema = z.object({ dataRequestId: uuid });
export const contractPdfJobSchema = z.object({ signatureId: uuid, locale: locale.optional() });

// ---------------------------------------------------------------- dead-letter
export const deadLetterJobSchema = z.object({
  queue: z.string(),
  jobId: z.string().nullable(),
  jobName: z.string(),
  data: z.unknown(),
  failedReason: z.string().max(2000),
  attemptsMade: z.number().int(),
  failedAt: z.string().datetime(),
});

/** Vazifa nomi → payload sxemasi. */
export const jobPayloadSchemas = {
  [JOBS.processAsset]: processAssetJobSchema,
  [JOBS.generateRingtone]: generateRingtoneJobSchema,
  [JOBS.indexEntity]: indexEntityJobSchema,
  [JOBS.reindexAll]: reindexAllJobSchema,
  [JOBS.syncChanged]: syncChangedJobSchema,
  [JOBS.deliverNotification]: deliverNotificationJobSchema,
  [JOBS.createNotification]: createNotificationJobSchema,
  [JOBS.releaseFanout]: releaseFanoutJobSchema,
  [JOBS.releaseFanoutChunk]: releaseFanoutChunkJobSchema,
  [JOBS.pushReceipts]: pushReceiptsJobSchema,
  [JOBS.sendCampaign]: sendCampaignJobSchema,
  [JOBS.royaltyCalculate]: royaltyCalculateJobSchema,
  [JOBS.billingRenewals]: billingRenewalsJobSchema,
  [JOBS.billingReminders]: billingRemindersJobSchema,
  [JOBS.billingExpire]: billingExpireJobSchema,
  [JOBS.dispatchOutbox]: dispatchOutboxJobSchema,
  [JOBS.aggregateDailyStats]: aggregateDailyStatsJobSchema,
  [JOBS.chartSnapshot]: chartSnapshotJobSchema,
  [JOBS.recommendationsNightly]: recommendationsNightlyJobSchema,
  [JOBS.ensurePartitions]: ensurePartitionsJobSchema,
  [JOBS.retention]: retentionJobSchema,
  [JOBS.expireDownloads]: expireDownloadsJobSchema,
  [JOBS.staleUploadsGc]: staleUploadsGcJobSchema,
  [JOBS.dataExport]: workerDataExportJobSchema,
  [JOBS.accountDeletion]: accountDeletionJobSchema,
  [JOBS.contractPdf]: contractPdfJobSchema,
  [JOBS.deadLetter]: deadLetterJobSchema,
} as const satisfies Record<JobName, z.ZodTypeAny>;
export type JobPayload<N extends JobName> = z.infer<(typeof jobPayloadSchemas)[N]>;

/** Vazifa qaysi navbatda. */
export const JOB_QUEUE: Record<JobName, WorkerQueueName> = {
  [JOBS.processAsset]: QUEUES.mediaProcessing,
  [JOBS.generateRingtone]: QUEUES.mediaProcessing,
  [JOBS.indexEntity]: QUEUES.searchIndex,
  [JOBS.reindexAll]: QUEUES.searchIndex,
  [JOBS.syncChanged]: QUEUES.searchIndex,
  [JOBS.deliverNotification]: QUEUES.notifications,
  [JOBS.createNotification]: QUEUES.notifications,
  [JOBS.releaseFanout]: QUEUES.notifications,
  [JOBS.releaseFanoutChunk]: QUEUES.notifications,
  [JOBS.pushReceipts]: QUEUES.notifications,
  [JOBS.sendCampaign]: QUEUES.notifications,
  [JOBS.royaltyCalculate]: QUEUES.royalty,
  [JOBS.billingRenewals]: QUEUES.billing,
  [JOBS.billingReminders]: QUEUES.billing,
  [JOBS.billingExpire]: QUEUES.billing,
  [JOBS.dispatchOutbox]: QUEUES.maintenance,
  [JOBS.aggregateDailyStats]: QUEUES.maintenance,
  [JOBS.chartSnapshot]: QUEUES.maintenance,
  [JOBS.recommendationsNightly]: QUEUES.maintenance,
  [JOBS.ensurePartitions]: QUEUES.maintenance,
  [JOBS.retention]: QUEUES.maintenance,
  [JOBS.expireDownloads]: QUEUES.maintenance,
  [JOBS.staleUploadsGc]: QUEUES.maintenance,
  [JOBS.dataExport]: QUEUES.privacy,
  [JOBS.accountDeletion]: QUEUES.privacy,
  [JOBS.contractPdf]: QUEUES.privacy,
  [JOBS.deadLetter]: QUEUES.deadLetter,
};

/**
 * Deterministik jobId (dedup): bir xil obyekt uchun navbatda bitta vazifa. BullMQ jobId'da `:` bo'lmasligi kerak.
 * `undefined` — dedup yo'q (masalan qo'lda ishga tushirilgan qayta hisoblash).
 */
export function defaultJobId<N extends JobName>(name: N, data: JobPayload<N>): string | undefined {
  const d = data as Record<string, unknown>;
  switch (name) {
    case JOBS.processAsset:
      return d.force ? undefined : `asset-${String(d.assetId)}`;
    case JOBS.generateRingtone:
      return `ringtone-${String(d.ringtoneId)}`;
    case JOBS.deliverNotification:
      return `notif-${String(d.notificationId)}`;
    case JOBS.createNotification:
      return `notif-dedupe-${String(d.dedupeKey).replace(/[^A-Za-z0-9_.-]/g, '_')}`;
    case JOBS.releaseFanout:
      return `fanout-${String(d.targetType)}-${String(d.targetId)}`;
    case JOBS.dataExport:
    case JOBS.accountDeletion:
      return `${name}-${String(d.dataRequestId)}`;
    case JOBS.contractPdf:
      return `contract-pdf-${String(d.signatureId)}`;
    default:
      return undefined;
  }
}
