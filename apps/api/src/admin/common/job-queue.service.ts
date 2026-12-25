import { Injectable, Logger } from '@nestjs/common';
import { SEARCH_ENTITIES, type DomainEventJob, type SearchEntity } from '@zornavo/shared';
import type { JobsOptions } from 'bullmq';
import { CatalogInvalidationService } from '../../discovery/common/catalog-invalidation.service';
import { ListenerQueuesService } from '../../notifications/listener-queues.service';
import { QueueProducer } from '../../queues/queue-producer.service';

/**
 * Admin modullari uchun navbat fasadi (API → worker). Hammasi yagona kontrakt orqali (`QueueProducer`):
 * qidiruv indeksi → `search-index/index`, hodisalar → `domain-events/<kind>`, eksport → `privacy/export`.
 * Navbatga qo'yib bo'lmasa asosiy amal buzilmaydi — xato logga yoziladi (worker outbox dispatcheri tiklaydi).
 */
/** `upsert` bo'lsa ham kontent ko'rinishini o'zgartiradigan sabablar. */
const VISIBILITY_REASONS = new Set([
  'publish',
  'takedown_restore',
  'admin_status',
  'merge',
  'revert',
  'editorial',
  'partner',
  'moderation',
]);

@Injectable()
export class JobQueueService {
  private readonly logger = new Logger(JobQueueService.name);

  constructor(
    private readonly producer: QueueProducer,
    private readonly listener: ListenerQueuesService,
    private readonly catalog: CatalogInvalidationService,
  ) {}

  /**
   * Katalog o'zgarishi: qidiruv indeksi (contracts/discovery sxemasi) + tinglovchi keshi (obyekt teglari,
   * `CatalogInvalidationService`). Barcha admin yo'llari (tahrir, moderatsiya, takedown/tiklash, birlashtirish,
   * qaytarish, tahririy pleylistlar) shu yerdan o'tadi. `video` (W34) indekslanadi; `label` — yo'q.
   * Ko'rinish o'zgarishi: `delete` yoki `VISIBILITY_REASONS` — bosh sahifa va chartlar ham yangilanadi.
   */
  async searchIndex(job: {
    op: 'upsert' | 'delete';
    entityType: string;
    entityIds: string[];
    reason?: string;
  }): Promise<void> {
    if (!(SEARCH_ENTITIES as readonly string[]).includes(job.entityType) || !job.entityIds.length)
      return;
    const entity = job.entityType as SearchEntity;
    const key = (
      {
        track: 'tracks',
        album: 'albums',
        artist: 'artists',
        playlist: 'playlists',
        video: 'videos',
      } as const
    )[entity];
    const visibility = job.op === 'delete' || VISIBILITY_REASONS.has(job.reason ?? '');
    await this.catalog.changed({ [key]: job.entityIds }, { visibility, index: job.op });
  }

  /** Admin/kontent hodisasi (worker bildirishnomaga aylantiradi). Job nomi = `kind`. */
  async notify(job: DomainEventJob, opts: JobsOptions = {}): Promise<void> {
    try {
      await this.producer.add(job.kind, job as never, opts);
    } catch (err) {
      this.logger.error({ err, kind: job.kind }, "domain-events navbatiga qo'yib bo'lmadi");
    }
  }

  /** Ma'lumot eksporti — listener `privacy` navbati bilan bir xil job (`privacy-<id>`, takror qo'yilmaydi). */
  async dataExport(job: {
    dataRequestId: string;
    userId: string;
    requestedAt?: Date;
  }): Promise<void> {
    const now = new Date().toISOString();
    try {
      await this.listener.privacy({
        version: 1,
        requestId: job.dataRequestId,
        userId: job.userId,
        type: 'export',
        notBefore: now,
        requestedAt: job.requestedAt?.toISOString() ?? now,
      });
    } catch (err) {
      this.logger.error(
        { err, dataRequestId: job.dataRequestId },
        "privacy navbatiga qo'yib bo'lmadi",
      );
    }
  }
}
