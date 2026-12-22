import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { QUEUE_NAMES, SEARCH_ENTITIES, domainEventJobSchema, privacyJobSchema, searchIndexJobSchema, type DomainEventJob, type QueueName, type SearchEntity } from '@zornavo/shared';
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

  /** Qidiruv indeksi (contracts/discovery sxemasi). `video` hozircha indekslanmaydi. */
  async searchIndex(job: { op: 'upsert' | 'delete'; entityType: string; entityIds: string[]; reason?: string }): Promise<void> {
    if (!(SEARCH_ENTITIES as readonly string[]).includes(job.entityType)) return;
    const entity = job.entityType as SearchEntity;
    for (let i = 0; i < job.entityIds.length; i += 500) {
      const ids = job.entityIds.slice(i, i + 500);
      await this.add(QUEUE_NAMES.searchIndex, `${entity}:${job.op}`, searchIndexJobSchema.parse({ op: job.op, entity, ids }));
    }
  }

  /** Admin/kontent hodisasi (worker bildirishnomaga aylantiradi). */
  async notify(job: DomainEventJob, opts: JobsOptions = {}): Promise<void> {
    await this.add(QUEUE_NAMES.domainEvents, job.kind, domainEventJobSchema.parse(job), opts);
  }

  /** Ma'lumot eksporti — listener `privacy` navbati bilan bir xil jobId (takror qo'yilmaydi). */
  async dataExport(job: { dataRequestId: string; userId: string; requestedAt?: Date }): Promise<void> {
    const now = new Date().toISOString();
    const payload = privacyJobSchema.parse({ version: 1, requestId: job.dataRequestId, userId: job.userId, type: 'export', notBefore: now, requestedAt: job.requestedAt?.toISOString() ?? now });
    await this.add(QUEUE_NAMES.privacy, 'export', payload, { jobId: `privacy-${job.dataRequestId}` });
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
