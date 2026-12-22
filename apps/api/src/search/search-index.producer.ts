import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { SEARCH_INDEX_QUEUE, searchIndexJobSchema, type SearchEntity, type SearchIndexJob } from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';

/**
 * `search-index` navbatiga vazifa qo'yadi (consumer — worker). Katalog/moderatsiya/admin modullari kontent
 * o'zgarganda chaqiradi: `producer.changed('track', [id])`. Vazifa ID'si deterministik — qisqa vaqt ichidagi
 * takroriy o'zgarishlar bitta vazifaga birlashadi (BullMQ dedup: bir xil jobId navbatda bo'lsa qo'shilmaydi).
 */
@Injectable()
export class SearchIndexProducer implements OnModuleDestroy {
  private readonly logger = new Logger(SearchIndexProducer.name);
  private queue?: Queue;

  constructor(private readonly config: AppConfig) {}

  private q(): Queue {
    if (!this.queue) {
      const url = new URL(this.config.get('REDIS_URL'));
      this.queue = new Queue(SEARCH_INDEX_QUEUE, {
        connection: {
          host: url.hostname,
          port: Number(url.port || 6379),
          username: url.username || undefined,
          password: url.password ? decodeURIComponent(url.password) : undefined,
          db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
          tls: url.protocol === 'rediss:' ? {} : undefined,
          maxRetriesPerRequest: 2,
        },
        defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 },
      });
    }
    return this.queue;
  }

  async enqueue(job: SearchIndexJob): Promise<void> {
    const parsed = searchIndexJobSchema.parse(job);
    const jobId =
      parsed.op === 'reindex'
        ? `reindex:${parsed.entity ?? 'all'}`
        : `${parsed.entity}:${parsed.op}:${[...parsed.ids].sort().join(',')}`.slice(0, 900);
    try {
      await this.q().add(parsed.op, parsed, { jobId: jobId.replace(/:/g, '_') });
    } catch (err) {
      // Indeks keyingi to'liq reindeksda tuzaladi; foydalanuvchi so'rovi to'xtamasin.
      this.logger.error({ err, job: { op: parsed.op } }, 'search-index navbatiga qo\'shilmadi');
    }
  }

  changed(entity: SearchEntity, ids: string[]): Promise<void> {
    return ids.length ? this.enqueue({ op: 'upsert', entity, ids: ids.slice(0, 500) }) : Promise.resolve();
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close().catch(() => undefined);
  }
}
