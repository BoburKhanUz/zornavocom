import { Injectable, Logger } from '@nestjs/common';
import { JOBS, type SearchEntity, type SearchIndexJob } from '@zornavo/shared';
import { QueueProducer } from '../queues/queue-producer.service';

/**
 * `search-index` navbatiga (`index` vazifasi) yozadi; worker API'ning `SearchIndexService.handleJob()` ini chaqiradi.
 * Katalog/moderatsiya/admin modullari kontent o'zgarganda: `producer.changed('track', [id])`. jobId deterministik
 * (kontrakt `defaultJobId`) — navbatda kutayotgan bir xil o'zgarishlar birlashadi.
 */
@Injectable()
export class SearchIndexProducer {
  private readonly logger = new Logger(SearchIndexProducer.name);

  constructor(private readonly producer: QueueProducer) {}

  async enqueue(job: SearchIndexJob): Promise<void> {
    try {
      await this.producer.add(JOBS.searchIndex, job);
    } catch (err) {
      // Indeks keyingi `sync-changed`/to'liq reindeksda tuzaladi; foydalanuvchi so'rovi to'xtamasin.
      this.logger.error({ err, job: { op: job.op } }, "search-index navbatiga qo'shilmadi");
    }
  }

  /** 500 tadan bo'laklab upsert. */
  async changed(entity: SearchEntity, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 500)
      await this.enqueue({ op: 'upsert', entity, ids: ids.slice(i, i + 500) });
  }

  async removed(entity: SearchEntity, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 500)
      await this.enqueue({ op: 'delete', entity, ids: ids.slice(i, i + 500) });
  }
}
