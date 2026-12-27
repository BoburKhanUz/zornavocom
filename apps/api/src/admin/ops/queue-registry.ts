import { Global, Injectable, Module } from '@nestjs/common';
import { WORKER_QUEUE_LIST, type WorkerQueueName } from '@zornavo/shared';
import type { Queue } from 'bullmq';
import { QueueProducer } from '../../queues/queue-producer.service';

/**
 * Admin "Tizim" bo'limi uchun navbatlarni ko'rish (hisoblagichlar, failed job'lar, retry). Navbatlar ro'yxati va
 * ulanish — yagona kontrakt (`@zornavo/shared` worker-jobs) va `QueueProducer`. Vazifa QO'SHISH faqat
 * `QueueProducer.add(JOBS.x, data)` orqali (payload Zod bilan tekshiriladi, jobId deterministik).
 */
export const KNOWN_QUEUES: readonly WorkerQueueName[] = WORKER_QUEUE_LIST;
export type QueueName = WorkerQueueName;
export const isKnownQueue = (q: string): q is QueueName =>
  (KNOWN_QUEUES as readonly string[]).includes(q);

@Injectable()
export class QueueRegistry {
  constructor(private readonly producer: QueueProducer) {}

  get(name: QueueName): Queue {
    return this.producer.queue(name);
  }
}

@Global()
@Module({ providers: [QueueRegistry], exports: [QueueRegistry] })
export class QueueModule {}
