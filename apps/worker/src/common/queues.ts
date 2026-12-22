import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { Queue, type ConnectionOptions, type DefaultJobOptions, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { defaultJobId, JOB_QUEUE, jobPayloadSchemas, QUEUES, type JobName, type JobPayload, type WorkerQueueName } from '@zornavo/shared';

/** Navbat bo'yicha standart vazifa sozlamalari: urinishlar, eksponensial backoff, tarixni tozalash. */
export const QUEUE_JOB_DEFAULTS: Record<WorkerQueueName, DefaultJobOptions> = {
  [QUEUES.mediaProcessing]: { attempts: 4, backoff: { type: 'exponential', delay: 30_000 } },
  [QUEUES.searchIndex]: { attempts: 6, backoff: { type: 'exponential', delay: 5_000 } },
  [QUEUES.notifications]: { attempts: 6, backoff: { type: 'exponential', delay: 10_000 } },
  [QUEUES.royalty]: { attempts: 3, backoff: { type: 'exponential', delay: 120_000 } },
  [QUEUES.billing]: { attempts: 4, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.maintenance]: { attempts: 3, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.privacy]: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 } },
  [QUEUES.deadLetter]: { attempts: 1 },
};

const COMMON_DEFAULTS: DefaultJobOptions = {
  removeOnComplete: { age: 24 * 3600, count: 5000 },
  removeOnFail: { age: 14 * 24 * 3600, count: 20000 },
};

/** BullMQ uchun Redis ulanishi: blokirovka qiluvchi buyruqlar uchun `maxRetriesPerRequest: null` shart. */
export function createBullConnection(url: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: null, enableReadyCheck: true });
}

export const BULL_CONNECTION = Symbol('BULL_CONNECTION');

/**
 * Navbatlarga vazifa qo'shish (worker ichida: fan-out, dispatcher, cron). Payload Zod bilan tekshiriladi,
 * dedup uchun deterministik jobId (`defaultJobId`).
 */
@Injectable()
export class QueueService implements OnApplicationShutdown {
  private readonly queues = new Map<WorkerQueueName, Queue>();

  constructor(@Inject(BULL_CONNECTION) private readonly connection: Redis) {}

  get connectionOptions(): ConnectionOptions {
    return this.connection;
  }

  queue(name: WorkerQueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, {
        connection: this.connection,
        defaultJobOptions: {
          ...COMMON_DEFAULTS,
          ...QUEUE_JOB_DEFAULTS[name],
          ...(name === QUEUES.deadLetter ? { removeOnComplete: false, removeOnFail: false } : {}),
        },
      });
      this.queues.set(name, q);
    }
    return q;
  }

  async add<N extends JobName>(name: N, data: JobPayload<N>, opts: JobsOptions = {}): Promise<string | undefined> {
    const parsed = jobPayloadSchemas[name].parse(data) as JobPayload<N>;
    const jobId = opts.jobId ?? defaultJobId(name, parsed);
    const job = await this.queue(JOB_QUEUE[name]).add(name, parsed, { ...opts, ...(jobId ? { jobId } : {}) });
    return job.id;
  }

  /** Ko'p vazifani bitta so'rovda (fan-out). */
  async addBulk<N extends JobName>(name: N, items: { data: JobPayload<N>; opts?: JobsOptions }[]): Promise<void> {
    if (!items.length) return;
    const q = this.queue(JOB_QUEUE[name]);
    await q.addBulk(
      items.map(({ data, opts }) => {
        const parsed = jobPayloadSchemas[name].parse(data) as JobPayload<N>;
        const jobId = opts?.jobId ?? defaultJobId(name, parsed);
        return { name, data: parsed, opts: { ...opts, ...(jobId ? { jobId } : {}) } };
      }),
    );
  }

  all(): Queue[] {
    return [...this.queues.values()];
  }

  /** JobRunner (onModuleDestroy) faol vazifalarni tugatgandan keyin: navbatlar va umumiy ulanish yopiladi. */
  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.all().map((q) => q.close().catch(() => undefined)));
    await this.connection.quit().catch(() => this.connection.disconnect());
  }
}
