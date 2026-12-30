import { z } from 'zod';
import { MAIL_QUEUE, MAIL_TEMPLATES, mailJobSchema, type MailTemplate } from './auth';
import { BILLING_JOBS, BILLING_QUEUE, billingJobPayloadSchemas } from './billing';
import {
  artistsMonthlyListenersJobSchema,
  cacheInvalidateJobSchema,
  chartsBuildJobSchema,
  DISCOVERY_QUEUE,
  recsDiscoverWeeklyJobSchema,
  recsNeighboursJobSchema,
  SEARCH_INDEX_QUEUE,
  searchIndexJobSchema,
} from './discovery';
import { legalChangeNotifyJobSchema } from './legal';
import {
  PRESALE_JOBS,
  PRESALE_PREVIEW_JOB,
  PRESALE_QUEUE,
  presaleJobPayloadSchemas,
  presalePreviewJobSchema,
} from './presale';
import {
  LISTENER_QUEUES,
  NOTIFICATION_JOB_NAME,
  notificationJobSchema,
  privacyJobSchema,
} from './listener';
import {
  moderationDecidedEventSchema,
  partnerApplicationDecidedEventSchema,
  releasePublishedEventSchema,
  supportRepliedEventSchema,
  takedownAppliedEventSchema,
  takedownRestoredEventSchema,
} from './queues';
import {
  contractPdfJobSchema,
  DOCUMENTS_QUEUE,
  MEDIA_PROCESSING_QUEUE,
  transcodeReleaseJobSchema,
  transcodeTrackRevisionJobSchema,
  validateUploadJobSchema,
} from './studio';

/**
 * Fon vazifalari (BullMQ) — YAGONA kontrakt: navbat nomlari, har bir vazifa nomi uchun BITTA Zod sxemasi,
 * vazifa → navbat, deterministik jobId va navbat bo'yicha standart sozlamalar. Ishlab chiqaruvchilar (API:
 * `QueueProducer`, worker: dispatcher/fan-out/cron) ham, iste'molchi (`apps/worker` JobRunner) ham shu yerdan oladi:
 *
 *   const data = jobPayloadSchemas[JOBS.processAsset].parse({ assetId });
 *   await queue(JOB_QUEUE[name]).add(name, data, { ...QUEUE_JOB_DEFAULTS[JOB_QUEUE[name]], jobId: defaultJobId(name, data) });
 *
 * Domen fayllaridagi sxemalar (discovery, listener, queues, billing, auth, studio) shu yerda ro'yxatga olinadi —
 * boshqa joyda navbat/job nomi qo'lda yozilmaydi.
 *
 * Qoidalar:
 * - Vazifa nomlari barcha navbatlar bo'yicha noyob (worker handler'lari nom bo'yicha topiladi).
 * - Payload'da asosan ID'lar; worker haqiqiy holatni DB'dan o'qiydi (payload eskirgan bo'lishi mumkin).
 *   Istisno — `mail` (xat manzili va bir martalik havola; job tugagach o'chiriladi, logga yozilmaydi).
 * - Har bir vazifa idempotent: bir xil `jobId` bilan qayta qo'shish dublikat yaratmaydi, qayta bajarish natijani buzmaydi.
 * - jobId'da `:` yo'q (BullMQ kalit ajratuvchisi).
 * - Yangi vazifa: shu faylga sxema + `JOB_QUEUE` + (kerak bo'lsa) `defaultJobId`; worker'da handler (aks holda
 *   `apps/worker/src/common/job-contract.spec.ts` yiqiladi).
 */

/** BullMQ navbat nomlari (`:` ishlatilmaydi — BullMQ kalit ajratuvchisi). */
export const QUEUES = {
  mediaProcessing: MEDIA_PROCESSING_QUEUE,
  searchIndex: SEARCH_INDEX_QUEUE,
  notifications: LISTENER_QUEUES.notifications,
  royalty: 'royalty',
  billing: BILLING_QUEUE,
  /** "Erta tinglash": go-live, premyera eslatmalari, avtomatik qaytarish, artist dayjesti (API PresaleJobsService). */
  presale: PRESALE_QUEUE,
  maintenance: 'maintenance',
  privacy: LISTENER_QUEUES.privacy,
  /** Hujjatlar (imzolangan shartnoma PDF). */
  documents: DOCUMENTS_QUEUE,
  /** Kashfiyot hisob-kitoblari (chartlar, tavsiyalar, oylik tinglovchilar, kesh) — API DiscoveryJobsService bajaradi. */
  discovery: DISCOVERY_QUEUE,
  /** Admin/kontent hodisalari (API) → worker bildirishnomaga aylantiradi. */
  domainEvents: 'domain-events',
  /** Tranzaksion xatlar (email tasdiqlash, parol tiklash ...). */
  mail: MAIL_QUEUE,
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
  validateUpload: 'validate-upload',
  transcodeRelease: 'transcode-release',
  transcodeTrackRevision: 'transcode-track-revision',
  /** Studio video moderatsiyaga yuborilganda: asl fayl HLS'ga tayyorligini ta'minlash + natija moderatsiyaga. */
  transcodeVideo: 'transcode-video',
  /** Trek audio xususiyatlari (tempo, energiya, dinamika, nutq/instrumental belgisi) — oqim filtrlari uchun. */
  audioFeaturesExtract: 'audio-features.extract',
  /** Xususiyati yo'q treklarni bo'laklab `audio-features.extract` ga qo'yish (kechasi + admin). */
  audioFeaturesBackfill: 'audio-features.backfill',
  /** Presale preview: 30 s alohida shifrlangan HLS (to'liq oqimdan klientda kesilmaydi). */
  presalePreview: PRESALE_PREVIEW_JOB,
  // search-index (API SearchIndexService bajaradi)
  searchIndex: 'index',
  searchSyncChanged: 'sync-changed',
  // notifications
  deliverNotification: NOTIFICATION_JOB_NAME,
  releaseFanout: 'release-fanout',
  releaseFanoutChunk: 'release-fanout-chunk',
  pushReceipts: 'push-receipts',
  sendCampaign: 'send-campaign',
  /** Huquqiy hujjat yangi versiyasi (13²-modda: 30 kun oldin xabar) — foydalanuvchilarga bo'laklab. */
  legalChangeNotify: 'legal-change-notify',
  /** Har dushanba: san'atkorlarga o'tgan hafta hisoboti. */
  artistWeekly: 'artist-weekly-report',
  // royalty
  royaltyCalculate: 'royalty-calculate',
  /** Admin yaratgan run'ni bajarish (API `RoyaltyCalculationService.execute(runId)`, idempotent). */
  royaltyExecuteRun: 'royalty-execute-run',
  /** Platforma ulushi o'zgarishi haqida sherikka xabar (API `PlatformShareNoticeService`). */
  royaltyShareNotices: 'royalty-share-notices',
  // billing (API BillingJobsService bajaradi)
  billingSweep: BILLING_JOBS.sweep,
  billingCharge: BILLING_JOBS.charge,
  billingExpirePending: BILLING_JOBS.expirePending,
  billingRetention: BILLING_JOBS.retention,
  billingFiscalRetry: BILLING_JOBS.fiscalRetry,
  // presale (API PresaleJobsService bajaradi)
  presaleSweep: PRESALE_JOBS.sweep,
  presaleDigest: PRESALE_JOBS.digest,
  presaleRefund: PRESALE_JOBS.refund,
  presaleStoreVoidedPoll: PRESALE_JOBS.storeVoidedPoll,
  // maintenance (stats, cron)
  dispatchOutbox: 'dispatch-outbox',
  aggregateDailyStats: 'aggregate-daily-stats',
  ensurePartitions: 'ensure-partitions',
  retention: 'retention',
  expireDownloads: 'expire-downloads',
  staleUploadsGc: 'stale-uploads-gc',
  smsReconcile: 'sms-reconcile',
  // privacy
  privacyExport: 'export',
  privacyDelete: 'delete',
  // documents
  contractPdf: 'contract-pdf',
  // discovery (API DiscoveryJobsService bajaradi)
  chartsBuild: 'charts.build',
  recsNeighbours: 'recs.neighbours',
  recsDiscoverWeekly: 'recs.discover_weekly',
  artistsMonthlyListeners: 'artists.monthly_listeners',
  cacheInvalidate: 'cache.invalidate',
  // domain-events (job nomi = hodisa turi)
  releasePublished: 'release.published',
  moderationDecided: 'moderation.decided',
  takedownApplied: 'takedown.applied',
  takedownRestored: 'takedown.restored',
  supportReplied: 'support.replied',
  partnerApplicationDecided: 'partner.application_decided',
  // mail (job nomi = shablon, MAIL_TEMPLATES)
  mailEmailVerify: 'email_verify',
  mailPasswordReset: 'password_reset',
  mailEmailChangeVerify: 'email_change_verify',
  mailEmailChangedNotice: 'email_changed_notice',
  mailPasswordChangedNotice: 'password_changed_notice',
  // dead-letter
  deadLetter: 'dead-letter',
} as const satisfies Record<string, string>;
export type JobName = (typeof JOBS)[keyof typeof JOBS];
/** Pochta job nomlari shablonlar ro'yxati bilan bir xil bo'lishi shart. */
export const MAIL_JOB_NAMES: readonly MailTemplate[] = MAIL_TEMPLATES;

const uuid = z.string().uuid();
/** YYYY-MM-DD (UTC kun). */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

// ---------------------------------------------------------------- media-processing
/** Outbox (dispatcher) va qayta ishlash: yuklangan faylni tekshirish + transkod. Studio `validate-upload` ham shu mantiq. */
export const processAssetJobSchema = z.object({
  assetId: uuid,
  /** true — `ready` bo'lsa ham qayta ishlash (masalan transkod sozlamalari o'zgarganda). */
  force: z.boolean().optional(),
});
export const generateRingtoneJobSchema = z.object({ ringtoneId: uuid });
/**
 * Studio videosi moderatsiyaga yuborildi: asl video (`videos.original_asset_id`) tayyor bo'lmasa shu yerda
 * qayta ishlanadi (HLS 360/480/720/1080p + kadr), natija `moderation_items.auto_checks.processing` ga yoziladi.
 */
export const transcodeVideoJobSchema = z.object({
  videoId: uuid,
  moderationItemId: uuid,
  requestedByUserId: uuid.optional(),
});
export const audioFeaturesExtractJobSchema = z.object({
  trackId: uuid,
  force: z.boolean().optional(),
});
export const audioFeaturesBackfillJobSchema = z.object({
  /** Keyset: shu trek ID'sidan keyingilar (bo'sh — boshidan). */
  afterTrackId: uuid.nullable().optional(),
  /** true — xususiyati borlarini ham qayta hisoblash. */
  force: z.boolean().optional(),
  /** Jami ko'pi bilan (bo'sh — hammasi). */
  remaining: z.number().int().min(1).max(1_000_000).optional(),
});

// ---------------------------------------------------------------- search-index
/** Kursor bo'yicha o'zgarganlarni indeksga yozish (API vazifa qo'ymagan holatlar uchun xavfsizlik to'ri). */
export const searchSyncChangedJobSchema = z.object({}).strict();

// ---------------------------------------------------------------- notifications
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
export const sendCampaignJobSchema = z.object({
  campaignId: uuid,
  afterUserId: uuid.nullable().optional(),
});

// ---------------------------------------------------------------- royalty
export const royaltyCalculateJobSchema = z.object({
  periodId: uuid.optional(),
  /** Davr oyining boshi (YYYY-MM-01). periodId bo'lmasa — o'tgan oy. */
  month: isoDate.optional(),
  /** Qayta hisoblash (yangi run). */
  rerun: z.boolean().optional(),
  requestedById: uuid.optional(),
});
/** Admin panelda yaratilgan (`running`) run — worker bajaradi; `running` bo'lmasa hech narsa qilinmaydi. */
export const royaltyExecuteRunJobSchema = z.object({ runId: uuid });
export const royaltyShareNoticesJobSchema = z.object({}).strict();

// ---------------------------------------------------------------- maintenance
export const dispatchOutboxJobSchema = z.object({}).strict();
export const aggregateDailyStatsJobSchema = z.object({
  /** Qaysi kun (UTC). Bo'sh — kecha. */
  date: isoDate.optional(),
});
export const ensurePartitionsJobSchema = z.object({
  monthsAhead: z.number().int().min(1).max(36).default(12),
});
export const retentionJobSchema = z.object({ dryRun: z.boolean().optional() });
export const expireDownloadsJobSchema = z.object({}).strict();
export const staleUploadsGcJobSchema = z.object({ dryRun: z.boolean().optional() });
/** OnlineGroup yetkazish hisobotlarini (DLR) webhook kelmagan xabarlar uchun so'rab solishtirish. */
export const smsReconcileJobSchema = z.object({
  limit: z.number().int().min(1).max(500).optional(),
});

// ---------------------------------------------------------------- privacy
export const privacyExportJobSchema = privacyJobSchema.refine((d) => d.type === 'export', {
  message: 'type=export',
  path: ['type'],
});
export const privacyDeleteJobSchema = privacyJobSchema.refine((d) => d.type === 'delete', {
  message: 'type=delete',
  path: ['type'],
});

// ---------------------------------------------------------------- mail
const mailJobFor = <T extends MailTemplate>(t: T) =>
  mailJobSchema.refine((d) => d.template === t, { message: `template=${t}`, path: ['template'] });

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

/** Vazifa nomi → payload sxemasi (har bir nom uchun BITTA sxema; producer ham, consumer ham parse qiladi). */
export const jobPayloadSchemas = {
  [JOBS.processAsset]: processAssetJobSchema,
  [JOBS.generateRingtone]: generateRingtoneJobSchema,
  [JOBS.validateUpload]: validateUploadJobSchema,
  [JOBS.transcodeRelease]: transcodeReleaseJobSchema,
  [JOBS.transcodeTrackRevision]: transcodeTrackRevisionJobSchema,
  [JOBS.transcodeVideo]: transcodeVideoJobSchema,
  [JOBS.audioFeaturesExtract]: audioFeaturesExtractJobSchema,
  [JOBS.audioFeaturesBackfill]: audioFeaturesBackfillJobSchema,
  [JOBS.searchIndex]: searchIndexJobSchema,
  [JOBS.searchSyncChanged]: searchSyncChangedJobSchema,
  [JOBS.deliverNotification]: notificationJobSchema,
  [JOBS.releaseFanout]: releaseFanoutJobSchema,
  [JOBS.releaseFanoutChunk]: releaseFanoutChunkJobSchema,
  [JOBS.pushReceipts]: pushReceiptsJobSchema,
  [JOBS.sendCampaign]: sendCampaignJobSchema,
  [JOBS.legalChangeNotify]: legalChangeNotifyJobSchema,
  [JOBS.artistWeekly]: z.object({ now: z.string().datetime().optional() }),
  [JOBS.royaltyCalculate]: royaltyCalculateJobSchema,
  [JOBS.royaltyExecuteRun]: royaltyExecuteRunJobSchema,
  [JOBS.royaltyShareNotices]: royaltyShareNoticesJobSchema,
  [JOBS.billingSweep]: billingJobPayloadSchemas[BILLING_JOBS.sweep],
  [JOBS.billingCharge]: billingJobPayloadSchemas[BILLING_JOBS.charge],
  [JOBS.billingExpirePending]: billingJobPayloadSchemas[BILLING_JOBS.expirePending],
  [JOBS.billingRetention]: billingJobPayloadSchemas[BILLING_JOBS.retention],
  [JOBS.billingFiscalRetry]: billingJobPayloadSchemas[BILLING_JOBS.fiscalRetry],
  [JOBS.presaleSweep]: presaleJobPayloadSchemas[PRESALE_JOBS.sweep],
  [JOBS.presaleDigest]: presaleJobPayloadSchemas[PRESALE_JOBS.digest],
  [JOBS.presaleRefund]: presaleJobPayloadSchemas[PRESALE_JOBS.refund],
  [JOBS.presaleStoreVoidedPoll]: presaleJobPayloadSchemas[PRESALE_JOBS.storeVoidedPoll],
  [JOBS.presalePreview]: presalePreviewJobSchema,
  [JOBS.dispatchOutbox]: dispatchOutboxJobSchema,
  [JOBS.aggregateDailyStats]: aggregateDailyStatsJobSchema,
  [JOBS.ensurePartitions]: ensurePartitionsJobSchema,
  [JOBS.retention]: retentionJobSchema,
  [JOBS.expireDownloads]: expireDownloadsJobSchema,
  [JOBS.staleUploadsGc]: staleUploadsGcJobSchema,
  [JOBS.smsReconcile]: smsReconcileJobSchema,
  [JOBS.privacyExport]: privacyExportJobSchema,
  [JOBS.privacyDelete]: privacyDeleteJobSchema,
  [JOBS.contractPdf]: contractPdfJobSchema,
  [JOBS.chartsBuild]: chartsBuildJobSchema,
  [JOBS.recsNeighbours]: recsNeighboursJobSchema,
  [JOBS.recsDiscoverWeekly]: recsDiscoverWeeklyJobSchema,
  [JOBS.artistsMonthlyListeners]: artistsMonthlyListenersJobSchema,
  [JOBS.cacheInvalidate]: cacheInvalidateJobSchema,
  [JOBS.releasePublished]: releasePublishedEventSchema,
  [JOBS.moderationDecided]: moderationDecidedEventSchema,
  [JOBS.takedownApplied]: takedownAppliedEventSchema,
  [JOBS.takedownRestored]: takedownRestoredEventSchema,
  [JOBS.supportReplied]: supportRepliedEventSchema,
  [JOBS.partnerApplicationDecided]: partnerApplicationDecidedEventSchema,
  [JOBS.mailEmailVerify]: mailJobFor('email_verify'),
  [JOBS.mailPasswordReset]: mailJobFor('password_reset'),
  [JOBS.mailEmailChangeVerify]: mailJobFor('email_change_verify'),
  [JOBS.mailEmailChangedNotice]: mailJobFor('email_changed_notice'),
  [JOBS.mailPasswordChangedNotice]: mailJobFor('password_changed_notice'),
  [JOBS.deadLetter]: deadLetterJobSchema,
} as const satisfies Record<JobName, z.ZodTypeAny>;
/** Payload turi (kirish — `z.input`: default qiymatli maydonlarni berish shart emas). */
export type JobPayload<N extends JobName> = z.input<(typeof jobPayloadSchemas)[N]>;
/** Parse qilingan payload (consumer handler'lari oladi). */
export type ParsedJobPayload<N extends JobName> = z.output<(typeof jobPayloadSchemas)[N]>;

/** Vazifa qaysi navbatda. */
export const JOB_QUEUE: Record<JobName, WorkerQueueName> = {
  [JOBS.processAsset]: QUEUES.mediaProcessing,
  [JOBS.generateRingtone]: QUEUES.mediaProcessing,
  [JOBS.validateUpload]: QUEUES.mediaProcessing,
  [JOBS.transcodeRelease]: QUEUES.mediaProcessing,
  [JOBS.transcodeTrackRevision]: QUEUES.mediaProcessing,
  [JOBS.transcodeVideo]: QUEUES.mediaProcessing,
  [JOBS.audioFeaturesExtract]: QUEUES.mediaProcessing,
  [JOBS.audioFeaturesBackfill]: QUEUES.mediaProcessing,
  [JOBS.searchIndex]: QUEUES.searchIndex,
  [JOBS.searchSyncChanged]: QUEUES.searchIndex,
  [JOBS.deliverNotification]: QUEUES.notifications,
  [JOBS.releaseFanout]: QUEUES.notifications,
  [JOBS.releaseFanoutChunk]: QUEUES.notifications,
  [JOBS.pushReceipts]: QUEUES.notifications,
  [JOBS.sendCampaign]: QUEUES.notifications,
  [JOBS.legalChangeNotify]: QUEUES.notifications,
  [JOBS.artistWeekly]: QUEUES.notifications,
  [JOBS.royaltyCalculate]: QUEUES.royalty,
  [JOBS.royaltyExecuteRun]: QUEUES.royalty,
  [JOBS.royaltyShareNotices]: QUEUES.royalty,
  [JOBS.billingSweep]: QUEUES.billing,
  [JOBS.billingCharge]: QUEUES.billing,
  [JOBS.billingExpirePending]: QUEUES.billing,
  [JOBS.billingRetention]: QUEUES.billing,
  [JOBS.billingFiscalRetry]: QUEUES.billing,
  [JOBS.presaleSweep]: QUEUES.presale,
  [JOBS.presaleDigest]: QUEUES.presale,
  [JOBS.presaleRefund]: QUEUES.presale,
  [JOBS.presaleStoreVoidedPoll]: QUEUES.presale,
  [JOBS.presalePreview]: QUEUES.mediaProcessing,
  [JOBS.dispatchOutbox]: QUEUES.maintenance,
  [JOBS.aggregateDailyStats]: QUEUES.maintenance,
  [JOBS.ensurePartitions]: QUEUES.maintenance,
  [JOBS.retention]: QUEUES.maintenance,
  [JOBS.expireDownloads]: QUEUES.maintenance,
  [JOBS.staleUploadsGc]: QUEUES.maintenance,
  [JOBS.smsReconcile]: QUEUES.maintenance,
  [JOBS.privacyExport]: QUEUES.privacy,
  [JOBS.privacyDelete]: QUEUES.privacy,
  [JOBS.contractPdf]: QUEUES.documents,
  [JOBS.chartsBuild]: QUEUES.discovery,
  [JOBS.recsNeighbours]: QUEUES.discovery,
  [JOBS.recsDiscoverWeekly]: QUEUES.discovery,
  [JOBS.artistsMonthlyListeners]: QUEUES.discovery,
  [JOBS.cacheInvalidate]: QUEUES.discovery,
  [JOBS.releasePublished]: QUEUES.domainEvents,
  [JOBS.moderationDecided]: QUEUES.domainEvents,
  [JOBS.takedownApplied]: QUEUES.domainEvents,
  [JOBS.takedownRestored]: QUEUES.domainEvents,
  [JOBS.supportReplied]: QUEUES.domainEvents,
  [JOBS.partnerApplicationDecided]: QUEUES.domainEvents,
  [JOBS.mailEmailVerify]: QUEUES.mail,
  [JOBS.mailPasswordReset]: QUEUES.mail,
  [JOBS.mailEmailChangeVerify]: QUEUES.mail,
  [JOBS.mailEmailChangedNotice]: QUEUES.mail,
  [JOBS.mailPasswordChangedNotice]: QUEUES.mail,
  [JOBS.deadLetter]: QUEUES.deadLetter,
};

/** Navbat bo'yicha standart vazifa sozlamalari (BullMQ `DefaultJobOptions` bilan mos). */
export interface QueueJobDefaults {
  attempts: number;
  backoff?: { type: 'exponential' | 'fixed'; delay: number };
  removeOnComplete?: boolean | { age: number; count?: number };
  removeOnFail?: boolean | { age: number; count?: number };
}
const KEEP = {
  removeOnComplete: { age: 24 * 3600, count: 5000 },
  removeOnFail: { age: 14 * 24 * 3600, count: 20000 },
} as const;
/**
 * `removeOnComplete: true` — kontent bo'yicha dedup qilinadigan vazifalar (qidiruv indeksi, hodisalar): tugagan
 * vazifa saqlanib qolsa, xuddi shu jobId bilan keyingi (yangi) o'zgarish e'tiborsiz qolardi.
 */
export const QUEUE_JOB_DEFAULTS: Record<WorkerQueueName, QueueJobDefaults> = {
  [QUEUES.mediaProcessing]: {
    ...KEEP,
    attempts: 4,
    backoff: { type: 'exponential', delay: 30_000 },
  },
  [QUEUES.searchIndex]: {
    ...KEEP,
    removeOnComplete: true,
    attempts: 6,
    backoff: { type: 'exponential', delay: 5_000 },
  },
  [QUEUES.notifications]: { ...KEEP, attempts: 6, backoff: { type: 'exponential', delay: 10_000 } },
  [QUEUES.royalty]: { ...KEEP, attempts: 3, backoff: { type: 'exponential', delay: 120_000 } },
  [QUEUES.billing]: { ...KEEP, attempts: 4, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.presale]: { ...KEEP, attempts: 4, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.maintenance]: { ...KEEP, attempts: 3, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.privacy]: { ...KEEP, attempts: 5, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.documents]: { ...KEEP, attempts: 5, backoff: { type: 'exponential', delay: 30_000 } },
  [QUEUES.discovery]: {
    ...KEEP,
    removeOnComplete: true,
    attempts: 3,
    backoff: { type: 'exponential', delay: 60_000 },
  },
  [QUEUES.domainEvents]: {
    ...KEEP,
    removeOnComplete: true,
    attempts: 6,
    backoff: { type: 'exponential', delay: 10_000 },
  },
  // Havolali xatlar Redis'da qolib ketmasin.
  [QUEUES.mail]: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 10_000 },
    removeOnComplete: true,
    removeOnFail: { age: 24 * 3600 },
  },
  [QUEUES.deadLetter]: { attempts: 1, removeOnComplete: false, removeOnFail: false },
};

/** Qisqa deterministik xesh (FNV-1a uslubida, 2×32 bit) — brauzerda ham ishlaydi (node:crypto'siz). */
export function stableJobHash(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x050c5d1f;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * Deterministik jobId (dedup): bir xil obyekt uchun navbatda bitta vazifa. BullMQ jobId'da `:` bo'lmasligi kerak.
 * `undefined` — dedup yo'q (BullMQ o'zi raqam beradi).
 */
export function defaultJobId<N extends JobName>(name: N, data: JobPayload<N>): string | undefined {
  const d = data as Record<string, unknown>;
  switch (name) {
    case JOBS.processAsset:
      return d.force ? undefined : `asset-${String(d.assetId)}`;
    case JOBS.generateRingtone:
      return `ringtone-${String(d.ringtoneId)}`;
    case JOBS.presalePreview:
      return `presale-preview-${String(d.presaleId)}`;
    case JOBS.presaleRefund:
      return `presale-refund-${String(d.purchaseId)}`;
    case JOBS.validateUpload:
      return `validate-${String(d.assetId)}`;
    case JOBS.transcodeTrackRevision:
      return `transcode-revision-${String(d.revisionId)}`;
    case JOBS.transcodeVideo:
      return `transcode-video-${String(d.videoId)}-${String(d.moderationItemId)}`;
    case JOBS.audioFeaturesExtract:
      return d.force ? undefined : `audio-features-${String(d.trackId)}`;
    case JOBS.audioFeaturesBackfill:
      return d.afterTrackId
        ? `audio-features-backfill-${String(d.afterTrackId)}${d.force ? '-f' : ''}`
        : undefined;
    case JOBS.searchIndex: {
      if (d.op === 'reindex') return `search-reindex-${String(d.entity ?? 'all')}`;
      const ids = [...(d.ids as string[])].sort();
      return ids.length === 1
        ? `search-${String(d.entity)}-${String(d.op)}-${ids[0]}`
        : `search-${String(d.entity)}-${String(d.op)}-${ids.length}-${stableJobHash(ids.join(','))}`;
    }
    case JOBS.deliverNotification:
      return `notif-${String(d.notificationId)}`;
    case JOBS.releaseFanout:
      return `fanout-${String(d.targetType)}-${String(d.targetId)}`;
    case JOBS.legalChangeNotify:
      return `legal-notify-${String(d.versionId)}-${String(d.afterUserId ?? 'start')}`;
    case JOBS.royaltyExecuteRun:
      return `royalty-run-${String(d.runId)}`;
    case JOBS.privacyExport:
    case JOBS.privacyDelete:
      return `privacy-${String(d.requestId)}`;
    case JOBS.contractPdf:
      return `contract-pdf-${String(d.signatureId)}`;
    case JOBS.releasePublished:
      return `release-published-${String(d.albumId ?? (d.trackIds as string[])[0] ?? 'none')}`;
    case JOBS.moderationDecided:
      return `moderation-decided-${String(d.moderationItemId)}-${String(d.decision)}`;
    case JOBS.takedownApplied:
      return `takedown-applied-${String(d.claimId)}`;
    case JOBS.takedownRestored:
      return `takedown-restored-${String(d.claimId)}`;
    case JOBS.partnerApplicationDecided:
      return `partner-decided-${String(d.applicationId)}`;
    case JOBS.supportReplied:
      return d.messageId ? `support-replied-${String(d.messageId)}` : undefined;
    default:
      return undefined;
  }
}
