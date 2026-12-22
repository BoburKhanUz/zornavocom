import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { QUEUE_NAMES, dataExportJobSchema, notificationJobSchema, searchIndexJobSchema, type DataExportJob, type NotificationJob, type QueueName, type SearchIndexJob } from '@zornavo/shared';
import { Queue, type JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { AppConfig } from '../../config/app-config.service';

/**
 * BullMQ prodyuseri (API → worker). Navbat nomlari va payloadlar `@zornavo/shared` (contracts/queues) da.
 * Navbatga qo'yib bo'lmasa asosiy amal buzilmaydi — xato logga yoziladi (worker davriy "reconcile" bilan tiklaydi).
 */
@Injectable()
export class JobQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(JobQueueService.name);
  private connection: IORedis | null = null;
  private readonly queues = new Map<QueueName, Queue>();

  constructor(private readonly config: AppConfig) {}

  private queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      this.connection ??= new IORedis(this.config.get('REDIS_URL'), { maxRetriesPerRequest: null, lazyConnect: true, enableOfflineQueue: true });
      q = new Queue(name, { connection: this.connection, defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000, removeOnFail: 5000 } });
      this.queues.set(name, q);
    }
    return q;
  }

  async searchIndex(job: SearchIndexJob): Promise<void> {
    await this.add(QUEUE_NAMES.searchIndex, `${job.op}:${job.entityType}`, searchIndexJobSchema.parse(job));
  }

  async notify(job: NotificationJob, opts: JobsOptions = {}): Promise<void> {
    await this.add(QUEUE_NAMES.notifications, job.kind, notificationJobSchema.parse(job), opts);
  }

  async dataExport(job: DataExportJob): Promise<void> {
    await this.add(QUEUE_NAMES.dataExport, 'export', dataExportJobSchema.parse(job), { jobId: `export-${job.dataRequestId}` });
  }

  private async add(name: QueueName, jobName: string, data: unknown, opts: JobsOptions = {}): Promise<void> {
    try {
      await this.queue(name).add(jobName, data, opts);
    } catch (err) {
      this.logger.error({ err, queue: name, jobName }, 'Navbatga qo\'yib bo\'lmadi');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
    await this.connection?.quit().catch(() => undefined);
  }
}
