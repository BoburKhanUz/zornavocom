import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  DOCUMENTS_QUEUE,
  documentsJobSchema,
  MEDIA_PROCESSING_QUEUE,
  mediaProcessingJobSchema,
  type DocumentsJob,
  type MediaProcessingJob,
} from '@zornavo/shared';
import { Queue } from 'bullmq';
import { AppConfig } from '../../config/app-config.service';

/**
 * Worker navbatlariga vazifa qo'shish (BullMQ). Payload shared sxemasi bilan tekshiriladi, `jobId` — idempotentlik
 * (bir xil vazifa ikki marta navbatga tushmaydi). Worker `apps/worker` shu navbatlarni o'qiydi.
 */
@Injectable()
export class StudioQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(StudioQueueService.name);
  private readonly queues = new Map<string, Queue>();

  constructor(private readonly config: AppConfig) {}

  private queue(name: string): Queue {
    let q = this.queues.get(name);
    if (!q) {
      const url = new URL(this.config.get('REDIS_URL'));
      q = new Queue(name, {
        connection: {
          host: url.hostname,
          port: Number(url.port || 6379),
          username: url.username ? decodeURIComponent(url.username) : undefined,
          password: url.password ? decodeURIComponent(url.password) : undefined,
          db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
          tls: url.protocol === 'rediss:' ? {} : undefined,
          maxRetriesPerRequest: 2,
        },
        defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
      });
      this.queues.set(name, q);
    }
    return q;
  }

  async media(job: MediaProcessingJob, jobId: string): Promise<string> {
    const data = mediaProcessingJobSchema.parse(job);
    const added = await this.queue(MEDIA_PROCESSING_QUEUE).add(data.type, data, { jobId });
    this.logger.log({ queue: MEDIA_PROCESSING_QUEUE, type: data.type, jobId }, 'Vazifa navbatga qo\'shildi');
    return added.id ?? jobId;
  }

  async documents(job: DocumentsJob, jobId: string): Promise<string> {
    const data = documentsJobSchema.parse(job);
    const added = await this.queue(DOCUMENTS_QUEUE).add(data.type, data, { jobId });
    return added.id ?? jobId;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => undefined)));
  }
}
