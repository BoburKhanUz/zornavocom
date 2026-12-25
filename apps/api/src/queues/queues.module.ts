import { Global, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfig } from '../config/app-config.service';
import { QUEUE_CONNECTION, QueueProducer } from './queue-producer.service';

/**
 * BullMQ ishlab chiqaruvchi (global). Faqat yozadi (Worker emas) — `maxRetriesPerRequest: 2`: Redis ishlamasa so'rov
 * tez xato bilan tugaydi (osilib qolmaydi). Ulanish dangasa (`lazyConnect`) — navbatga birinchi yozishda ochiladi;
 * Redis vaqtincha ishlamasa buyruqlar navbatda kutadi (`enableOfflineQueue`).
 */
@Global()
@Module({
  providers: [
    {
      provide: QUEUE_CONNECTION,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new Redis(config.get('REDIS_URL'), {
          maxRetriesPerRequest: 2,
          lazyConnect: true,
          enableOfflineQueue: true,
        }),
    },
    QueueProducer,
  ],
  exports: [QueueProducer],
})
export class QueuesModule {}
