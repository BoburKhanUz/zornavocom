import { Injectable, Logger } from '@nestjs/common';
import { JOBS, SEARCH_ENTITIES, type DomainEventJob, type SearchEntity } from '@zornavo/shared';
import type { JobsOptions } from 'bullmq';
import { ListenerQueuesService } from '../../notifications/listener-queues.service';
import { QueueProducer } from '../../queues/queue-producer.service';
import { SearchIndexProducer } from '../../search/search-index.producer';

/**
 * Admin modullari uchun navbat fasadi (API → worker). Hammasi yagona kontrakt orqali (`QueueProducer`):
 * qidiruv indeksi → `search-index/index`, hodisalar → `domain-events/<kind>`, eksport → `privacy/export`.
 * Navbatga qo'yib bo'lmasa asosiy amal buzilmaydi — xato logga yoziladi (worker outbox dispatcheri tiklaydi).
 */
@Injectable()
export class JobQueueService {
  private readonly logger = new Logger(JobQueueService.name);

  constructor(
    private readonly producer: QueueProducer,
    private readonly search: SearchIndexProducer,
    private readonly listener: ListenerQueuesService,
  ) {}

  /** Qidiruv indeksi (contracts/discovery sxemasi). `video`/`label` hozircha indekslanmaydi. */
  async searchIndex(job: { op: 'upsert' | 'delete'; entityType: string; entityIds: string[]; reason?: string }): Promise<void> {
    if (!(SEARCH_ENTITIES as readonly string[]).includes(job.entityType) || !job.entityIds.length) return;
    const entity = job.entityType as SearchEntity;
    if (job.op === 'delete') await this.search.removed(entity, job.entityIds);
    else await this.search.changed(entity, job.entityIds);
  }

  /** Admin/kontent hodisasi (worker bildirishnomaga aylantiradi). Job nomi = `kind`. */
  async notify(job: DomainEventJob, opts: JobsOptions = {}): Promise<void> {
    try {
      await this.producer.add(job.kind, job as never, opts);
    } catch (err) {
      this.logger.error({ err, kind: job.kind }, 'domain-events navbatiga qo\'yib bo\'lmadi');
    }
  }

  /** Ma'lumot eksporti — listener `privacy` navbati bilan bir xil job (`privacy-<id>`, takror qo'yilmaydi). */
  async dataExport(job: { dataRequestId: string; userId: string; requestedAt?: Date }): Promise<void> {
    const now = new Date().toISOString();
    try {
      await this.listener.privacy({ version: 1, requestId: job.dataRequestId, userId: job.userId, type: 'export', notBefore: now, requestedAt: job.requestedAt?.toISOString() ?? now });
    } catch (err) {
      this.logger.error({ err, dataRequestId: job.dataRequestId }, 'privacy navbatiga qo\'yib bo\'lmadi');
    }
  }
}
