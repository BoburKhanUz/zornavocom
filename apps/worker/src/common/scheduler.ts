import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import type { Logger } from 'pino';
import {
  JOB_QUEUE,
  jobPayloadSchemas,
  JOBS,
  QUEUES,
  type JobName,
  type WorkerQueueName,
} from '@zornavo/shared';
import { WorkerConfig } from '../config/worker-config.service';
import { errorMessage } from './errors';
import { LOGGER } from './logger';
import { QueueService } from './queues';

export interface ScheduleDef {
  id: string;
  job: JobName;
  /** cron (Asia/Tashkent) yoki `every` (ms). */
  pattern?: string;
  every?: number;
  data: Record<string, unknown>;
}

const TZ = 'Asia/Tashkent';

/** Avvalgi versiyadagi jadvallar (dublikat chart/tavsiya/billing qobiqlari) — ishga tushishda olib tashlanadi. */
const LEGACY_SCHEDULES: [WorkerQueueName, string][] = [
  [QUEUES.maintenance, 'chart-daily'],
  [QUEUES.maintenance, 'chart-weekly'],
  [QUEUES.maintenance, 'chart-monthly'],
  [QUEUES.maintenance, 'recommendations-nightly'],
  [QUEUES.billing, 'billing-renewals'],
  [QUEUES.billing, 'billing-reminders'],
  [QUEUES.billing, 'billing-expire'],
];

/**
 * Takroriy vazifalar (BullMQ job scheduler). Vaqtlar Toshkent vaqti bo'yicha; og'ir vazifalar tungi soatlarda.
 * `upsertJobScheduler` idempotent — har bir replika ishga tushganda qayta yozadi, dublikat bo'lmaydi.
 */
export const SCHEDULES: ScheduleDef[] = [
  { id: 'dispatch-outbox', job: JOBS.dispatchOutbox, every: 60_000, data: {} },
  { id: 'search-sync-changed', job: JOBS.searchSyncChanged, every: 5 * 60_000, data: {} },
  { id: 'aggregate-daily-stats', job: JOBS.aggregateDailyStats, pattern: '20 0 * * *', data: {} },
  // Kechagi kunni qayta hisoblash: kechikib kelgan (14 kungacha qabul qilinadigan) hodisalar uchun.
  {
    id: 'aggregate-daily-stats-late',
    job: JOBS.aggregateDailyStats,
    pattern: '40 3 * * *',
    data: {},
  },
  // Kashfiyot (API DiscoveryJobsService): chartlar kunlik statistikadan keyin.
  {
    id: 'charts-daily',
    job: JOBS.chartsBuild,
    pattern: '10 1 * * *',
    data: { type: 'charts.build', period: 'daily' },
  },
  {
    id: 'charts-weekly',
    job: JOBS.chartsBuild,
    pattern: '30 1 * * 1',
    data: { type: 'charts.build', period: 'weekly' },
  },
  {
    id: 'charts-monthly',
    job: JOBS.chartsBuild,
    pattern: '50 1 1 * *',
    data: { type: 'charts.build', period: 'monthly' },
  },
  {
    id: 'recs-neighbours',
    job: JOBS.recsNeighbours,
    pattern: '15 2 * * *',
    data: { type: 'recs.neighbours' },
  },
  {
    id: 'artists-monthly-listeners',
    job: JOBS.artistsMonthlyListeners,
    pattern: '45 2 * * *',
    data: { type: 'artists.monthly_listeners' },
  },
  {
    id: 'recs-discover-weekly',
    job: JOBS.recsDiscoverWeekly,
    pattern: '0 5 * * 1',
    data: { type: 'recs.discover_weekly' },
  },
  // Oqim: xususiyati yo'q treklar (yangi yuklashlar o'tkazib yuborilgan bo'lsa ham) — kechasi bo'laklab.
  {
    id: 'audio-features-backfill',
    job: JOBS.audioFeaturesBackfill,
    pattern: '30 3 * * *',
    data: {},
  },
  {
    id: 'ensure-partitions',
    job: JOBS.ensurePartitions,
    pattern: '5 3 1 * *',
    data: { monthsAhead: 12 },
  },
  { id: 'retention', job: JOBS.retention, pattern: '25 4 * * *', data: {} },
  { id: 'expire-downloads', job: JOBS.expireDownloads, pattern: '7 * * * *', data: {} },
  { id: 'stale-uploads-gc', job: JOBS.staleUploadsGc, pattern: '45 4 * * *', data: {} },
  // SMS: OnlineGroup DLR webhook'i kelmagan xabarlar (60 so'rov/daqiqa limiti yuborish bilan umumiy — limit kichik).
  { id: 'sms-reconcile', job: JOBS.smsReconcile, every: 10 * 60_000, data: { limit: 50 } },
  // Billing (API BillingJobsService; API ichidagi BILLING_SCHEDULER_ENABLED productionda o'chiq).
  { id: 'billing-sweep', job: JOBS.billingSweep, every: 10 * 60_000, data: {} },
  { id: 'billing-expire-pending', job: JOBS.billingExpirePending, pattern: '35 * * * *', data: {} },
  { id: 'billing-fiscal-retry', job: JOBS.billingFiscalRetry, pattern: '50 * * * *', data: {} },
  { id: 'billing-retention', job: JOBS.billingRetention, pattern: '55 4 * * *', data: {} },
  // Erta tinglash (API PresaleJobsService): holatlar, premyera eslatmalari, avtomatik qaytarish; kunlik dayjest.
  { id: 'presale-sweep', job: JOBS.presaleSweep, every: 5 * 60_000, data: {} },
  { id: 'presale-digest', job: JOBS.presaleDigest, pattern: '5 20 * * *', data: {} },
  // Do'kon qaytarishlari zaxirasi: Google Play voidedpurchases (RTDN yo'qolsa ham). Sozlanmagan bo'lsa — darhol o'tadi.
  {
    id: 'presale-store-voided-poll',
    job: JOBS.presaleStoreVoidedPoll,
    pattern: '17 * * * *',
    data: {},
  },
  // San'atkorga haftalik hisobot: dushanba ertalab (kunlik statistika 03:40 da yakunlanadi).
  { id: 'artist-weekly', job: JOBS.artistWeekly, pattern: '10 10 * * 1', data: {} },
  // Royalti: har oyning 3-kuni o'tgan oy uchun (davr yopilishi va kechikkan hodisalar uchun 2 kun zaxira).
  { id: 'royalty-monthly', job: JOBS.royaltyCalculate, pattern: '0 5 3 * *', data: {} },
  // Platforma ulushi o'zgarishi haqida sherikka xabar (oshirish — kamida 30 kun oldin).
  { id: 'royalty-share-notices', job: JOBS.royaltyShareNotices, every: 5 * 60_000, data: {} },
];

@Injectable()
export class SchedulerService implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueService,
    private readonly config: WorkerConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.get('WORKER_SCHEDULER_ENABLED')) return;
    const enabled = this.config.get('WORKER_QUEUE_SET');
    // Eski (o'chirilgan) jadvallar — takroriy vazifa yangi job nomiga o'tdi; Redis'da qolib ketmasin.
    for (const [queue, id] of LEGACY_SCHEDULES)
      await this.queues
        .queue(queue)
        .removeJobScheduler(id)
        .catch(() => undefined);
    for (const s of SCHEDULES) {
      const queue = JOB_QUEUE[s.job];
      if (!enabled.has(queue)) continue;
      try {
        jobPayloadSchemas[s.job].parse(s.data);
        await this.queues
          .queue(queue)
          .upsertJobScheduler(
            s.id,
            s.pattern ? { pattern: s.pattern, tz: TZ } : { every: s.every! },
            { name: s.job, data: s.data },
          );
      } catch (err) {
        this.logger.error(
          { schedule: s.id, err: errorMessage(err) },
          "takroriy vazifani ro'yxatdan o'tkazib bo'lmadi",
        );
      }
    }
    this.logger.info({ count: SCHEDULES.length }, "takroriy vazifalar ro'yxatdan o'tdi");
  }
}
