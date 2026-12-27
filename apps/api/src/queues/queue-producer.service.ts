import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import {
  defaultJobId,
  JOB_QUEUE,
  jobPayloadSchemas,
  QUEUE_JOB_DEFAULTS,
  type JobName,
  type JobPayload,
  type WorkerQueueName,
} from '@zornavo/shared';
import { Queue, type Job, type JobsOptions } from 'bullmq';
import type Redis from 'ioredis';

/** BullMQ uchun Redis ulanishi (`maxRetriesPerRequest: null` shart). API'da `QueuesModule`, worker'da `BULL_CONNECTION`. */
export const QUEUE_CONNECTION = Symbol('QUEUE_CONNECTION');

/**
 * YAGONA BullMQ ishlab chiqaruvchi (API ham, worker ham). Navbat, payload sxemasi, jobId va standart sozlamalar
 * `@zornavo/shared` (contracts/worker-jobs) dan: `add(JOBS.x, data)` → `jobPayloadSchemas[x].parse(data)` →
 * `JOB_QUEUE[x]` navbatiga `defaultJobId(x, data)` bilan. Worker xuddi shu sxema bilan qayta parse qiladi.
 */
@Injectable()
export class QueueProducer implements OnApplicationShutdown {
  private readonly queues = new Map<WorkerQueueName, Queue>();

  constructor(@Inject(QUEUE_CONNECTION) private readonly connection: Redis) {}

  get connectionOptions(): Redis {
    return this.connection;
  }

  queue(name: WorkerQueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, {
        connection: this.connection,
        defaultJobOptions: QUEUE_JOB_DEFAULTS[name],
      });
      this.queues.set(name, q);
    }
    return q;
  }

  /** Payload tekshiriladi (Zod); jobId — `opts.jobId` yoki kontraktdagi deterministik qiymat. Qaytaradi: job id. */
  async add<N extends JobName>(
    name: N,
    data: JobPayload<N>,
    opts: JobsOptions = {},
  ): Promise<string | undefined> {
    const parsed = jobPayloadSchemas[name].parse(data) as JobPayload<N>;
    const jobId = opts.jobId ?? defaultJobId(name, parsed);
    if (jobId?.includes(':')) throw new Error(`jobId ':' belgisiz bo'lishi kerak: ${jobId}`);
    const job = await this.queue(JOB_QUEUE[name]).add(name, parsed, {
      ...opts,
      ...(jobId ? { jobId } : {}),
    });
    return job.id;
  }

  /** Ko'p vazifani bitta so'rovda (fan-out). */
  async addBulk<N extends JobName>(
    name: N,
    items: { data: JobPayload<N>; opts?: JobsOptions }[],
  ): Promise<void> {
    if (!items.length) return;
    await this.queue(JOB_QUEUE[name]).addBulk(
      items.map(({ data, opts }) => {
        const parsed = jobPayloadSchemas[name].parse(data) as JobPayload<N>;
        const jobId = opts?.jobId ?? defaultJobId(name, parsed);
        return { name, data: parsed, opts: { ...opts, ...(jobId ? { jobId } : {}) } };
      }),
    );
  }

  getJob(queue: WorkerQueueName, jobId: string): Promise<Job | undefined> {
    return this.queue(queue).getJob(jobId);
  }

  all(): Queue[] {
    return [...this.queues.values()];
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.all().map((q) => q.close().catch(() => undefined)));
    this.queues.clear();
    await this.connection.quit().catch(() => this.connection.disconnect());
  }
}
