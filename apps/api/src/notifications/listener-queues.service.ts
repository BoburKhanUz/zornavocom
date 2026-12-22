import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { LISTENER_QUEUES, NOTIFICATION_JOB_NAME, notificationJobSchema, privacyJobSchema, type NotificationJob, type PrivacyJob } from '@zornavo/shared';
import { Queue, type JobsOptions } from 'bullmq';
import Redis from 'ioredis';
import { AppConfig } from '../config/app-config.service';

const DEFAULTS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

/**
 * API → worker navbatlari (BullMQ, standart prefiks `bull`). Payload'lar `packages/shared` sxemalari bilan
 * tekshiriladi (worker ham shu sxemalar bilan parse qiladi). jobId deterministik — takroriy enqueue dublikat bermaydi.
 */
@Injectable()
export class ListenerQueuesService implements OnModuleDestroy {
  private readonly logger = new Logger(ListenerQueuesService.name);
  private connection?: Redis;
  private readonly queues = new Map<string, Queue>();

  constructor(private readonly config: AppConfig) {}

  private queue(name: string): Queue {
    let q = this.queues.get(name);
    if (!q) {
      this.connection ??= new Redis(this.config.get('REDIS_URL'), { maxRetriesPerRequest: null, enableOfflineQueue: true });
      q = new Queue(name, { connection: this.connection, defaultJobOptions: DEFAULTS });
      this.queues.set(name, q);
    }
    return q;
  }

  async notification(job: NotificationJob): Promise<void> {
    const data = notificationJobSchema.parse(job);
    await this.queue(LISTENER_QUEUES.notifications).add(NOTIFICATION_JOB_NAME, data, { jobId: `notif:${data.notificationId}` });
  }

  async privacy(job: PrivacyJob): Promise<void> {
    const data = privacyJobSchema.parse(job);
    const delay = Math.max(0, new Date(data.notBefore).getTime() - Date.now());
    await this.queue(LISTENER_QUEUES.privacy).add(data.type, data, { jobId: `privacy:${data.requestId}`, delay });
  }

  /** Bekor qilingan o'chirish so'rovi: kechiktirilgan job olib tashlanadi (worker baribir statusni tekshiradi). */
  async cancelPrivacy(requestId: string): Promise<void> {
    const job = await this.queue(LISTENER_QUEUES.privacy).getJob(`privacy:${requestId}`);
    await job?.remove().catch((err: unknown) => this.logger.warn({ err, requestId }, 'privacy job olib tashlanmadi'));
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => undefined)));
    await this.connection?.quit().catch(() => undefined);
  }
}
