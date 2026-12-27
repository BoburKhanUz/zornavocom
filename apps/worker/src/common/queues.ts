import { Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { QUEUE_CONNECTION, QueueProducer } from '../../../api/src/queues/queue-producer.service';

/** BullMQ uchun Redis ulanishi: blokirovka qiluvchi buyruqlar uchun `maxRetriesPerRequest: null` shart. */
export function createBullConnection(url: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: null, enableReadyCheck: true });
}

/** Worker'ning umumiy BullMQ ulanishi — API `QueueProducer` ham shu token orqali oladi. */
export const BULL_CONNECTION = QUEUE_CONNECTION;

/**
 * Worker ichidagi ishlab chiqaruvchi (fan-out, dispatcher, cron) — API'ning `QueueProducer` i (bitta amalga oshirish:
 * Zod tekshiruvi, `defaultJobId`, `QUEUE_JOB_DEFAULTS`). Umumiy ulanish shu yerda yopiladi (JobRunner'dan keyin).
 */
@Injectable()
export class QueueService extends QueueProducer {}
