import { Global, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { Queue, type JobsOptions } from 'bullmq';
import { AppConfig } from '../../config/app-config.service';

/**
 * BullMQ navbatlari (apps/worker ishlov beradi). Nomlar — worker bilan kelishuv: o'zgartirilmaydi.
 * `royalty` — royalti run'lari ({ runId }), `notifications` — push kampaniyalar ({ campaignId }).
 */
export const KNOWN_QUEUES = ['transcode', 'notifications', 'search-index', 'royalty', 'sms', 'stats', 'emails', 'payments'] as const;
export type QueueName = (typeof KNOWN_QUEUES)[number];
export const isKnownQueue = (q: string): q is QueueName => (KNOWN_QUEUES as readonly string[]).includes(q);

/** Navbat obyektlari lazy yaratiladi (Redis ulanishi faqat kerak bo'lganda) va yopilishda yopiladi. */
@Injectable()
export class QueueRegistry implements OnModuleDestroy {
  private readonly logger = new Logger(QueueRegistry.name);
  private readonly queues = new Map<QueueName, Queue>();

  constructor(private readonly config: AppConfig) {}

  get(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      const url = new URL(this.config.get('REDIS_URL'));
      q = new Queue(name, {
        connection: {
          host: url.hostname,
          port: Number(url.port || 6379),
          username: url.username || undefined,
          password: url.password ? decodeURIComponent(url.password) : undefined,
          db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
          tls: url.protocol === 'rediss:' ? {} : undefined,
          maxRetriesPerRequest: null,
        },
      });
      q.on('error', (err) => this.logger.warn({ err, queue: name }, 'Navbat xatosi'));
      this.queues.set(name, q);
    }
    return q;
  }

  async add(name: QueueName, jobName: string, data: Record<string, unknown>, opts: JobsOptions = {}): Promise<string> {
    const job = await this.get(name).add(jobName, data, { attempts: 3, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: 1000, removeOnFail: 5000, ...opts });
    return job.id ?? '';
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => undefined)));
    this.queues.clear();
  }
}

@Global()
@Module({ providers: [QueueRegistry], exports: [QueueRegistry] })
export class QueueModule {}
