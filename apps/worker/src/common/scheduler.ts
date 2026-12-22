import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import type { Logger } from 'pino';
import { JOB_QUEUE, JOBS, type JobName } from '@zornavo/shared';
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

/**
 * Takroriy vazifalar (BullMQ job scheduler). Vaqtlar Toshkent vaqti bo'yicha; og'ir vazifalar tungi soatlarda.
 * `upsertJobScheduler` idempotent — har bir replika ishga tushganda qayta yozadi, dublikat bo'lmaydi.
 */
export const SCHEDULES: ScheduleDef[] = [
  { id: 'dispatch-outbox', job: JOBS.dispatchOutbox, every: 60_000, data: {} },
  { id: 'search-sync-changed', job: JOBS.syncChanged, every: 5 * 60_000, data: {} },
  { id: 'aggregate-daily-stats', job: JOBS.aggregateDailyStats, pattern: '20 0 * * *', data: {} },
  // Kechagi kunni qayta hisoblash: kechikib kelgan (14 kungacha qabul qilinadigan) hodisalar uchun.
  { id: 'aggregate-daily-stats-late', job: JOBS.aggregateDailyStats, pattern: '40 3 * * *', data: {} },
  { id: 'chart-daily', job: JOBS.chartSnapshot, pattern: '10 1 * * *', data: { period: 'daily' } },
  { id: 'chart-weekly', job: JOBS.chartSnapshot, pattern: '30 1 * * 1', data: { period: 'weekly' } },
  { id: 'chart-monthly', job: JOBS.chartSnapshot, pattern: '50 1 1 * *', data: { period: 'monthly' } },
  { id: 'recommendations-nightly', job: JOBS.recommendationsNightly, pattern: '15 2 * * *', data: {} },
  { id: 'ensure-partitions', job: JOBS.ensurePartitions, pattern: '5 3 1 * *', data: { monthsAhead: 12 } },
  { id: 'retention', job: JOBS.retention, pattern: '25 4 * * *', data: {} },
  { id: 'expire-downloads', job: JOBS.expireDownloads, pattern: '7 * * * *', data: {} },
  { id: 'stale-uploads-gc', job: JOBS.staleUploadsGc, pattern: '45 4 * * *', data: {} },
  { id: 'billing-renewals', job: JOBS.billingRenewals, pattern: '12 * * * *', data: {} },
  { id: 'billing-reminders', job: JOBS.billingReminders, pattern: '0 11 * * *', data: {} },
  { id: 'billing-expire', job: JOBS.billingExpire, pattern: '35 * * * *', data: {} },
  // Royalti: har oyning 3-kuni o'tgan oy uchun (davr yopilishi va kechikkan hodisalar uchun 2 kun zaxira).
  { id: 'royalty-monthly', job: JOBS.royaltyCalculate, pattern: '0 5 3 * *', data: {} },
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
    for (const s of SCHEDULES) {
      const queue = JOB_QUEUE[s.job];
      if (!enabled.has(queue)) continue;
      try {
        await this.queues
          .queue(queue)
          .upsertJobScheduler(s.id, s.pattern ? { pattern: s.pattern, tz: TZ } : { every: s.every! }, { name: s.job, data: s.data });
      } catch (err) {
        this.logger.error({ schedule: s.id, err: errorMessage(err) }, 'takroriy vazifani ro\'yxatdan o\'tkazib bo\'lmadi');
      }
    }
    this.logger.info({ count: SCHEDULES.length }, 'takroriy vazifalar ro\'yxatdan o\'tdi');
  }
}
