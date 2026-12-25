import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Redis } from 'ioredis';
import { JOBS, SEARCH_ENTITIES, type ParsedJobPayload, type SearchEntity } from '@zornavo/shared';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { REDIS } from '../../../api/src/redis/redis.module';
import { MeiliClient } from '../../../api/src/search/meili.client';
import { SearchIndexService } from '../../../api/src/search/search-index.service';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { WorkerMetrics } from '../common/metrics';

const SYNC_BATCH = 500;
const MAX_BATCHES = 10;
export const searchCursorKey = (e: SearchEntity) => `search:sync:cursor:${e}`;

/**
 * search-index navbati. Indekslash mantiqi — API'ning `SearchIndexService` i (API qidiruvi aynan shu indekslarni
 * o'qiydi: `MEILI_INDEX_PREFIX`, sinonimlar, lotin/kirill shakllari) — worker o'zining alohida hujjat/indeks
 * kodini saqlamaydi.
 * - `index` — API producer (`SearchIndexProducer`, admin `JobQueueService`) qo'yadi: upsert/delete/reindex.
 * - `sync-changed` (har 5 daqiqa) — `updated_at` (va reliz vaqti kelgan) bo'yicha kursor: API vazifa qo'ymagan
 *   o'zgarishlar ham indeksga tushadi.
 */
@Injectable()
export class SearchProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly index: SearchIndexService,
    private readonly meili: MeiliClient,
    private readonly metrics: WorkerMetrics,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.searchIndex]: (d) => this.handleIndex(d),
      [JOBS.searchSyncChanged]: (_d, ctx) => this.syncChanged(ctx),
    };
  }

  async handleIndex(d: ParsedJobPayload<typeof JOBS.searchIndex>): Promise<unknown> {
    if (!this.meili.enabled) return { skipped: 'meili_disabled' };
    const res = await this.index.handleJob(d);
    if (d.op !== 'reindex')
      this.metrics.searchDocuments.inc({ index: d.entity, op: d.op }, d.ids.length);
    return res;
  }

  private table(entity: SearchEntity): Prisma.Sql {
    return Prisma.raw(
      {
        track: 'tracks',
        album: 'albums',
        artist: 'artists',
        playlist: 'playlists',
        video: 'videos',
      }[entity],
    );
  }

  /** Kursordan keyin o'zgargan yozuvlar (`updated_at` bo'yicha tartiblangan). */
  async changedIds(
    entity: SearchEntity,
    after: Date,
    until: Date,
    take: number,
  ): Promise<{ id: string; at: Date }[]> {
    return this.prisma.$queryRaw<{ id: string; at: Date }[]>(Prisma.sql`
      SELECT id, updated_at AS at FROM ${this.table(entity)}
      WHERE updated_at > ${after} AND updated_at <= ${until} ORDER BY updated_at, id LIMIT ${take}`);
  }

  /** Reliz vaqti (release_at) shu oraliqda kelgan trek/albomlar — `updated_at` o'zgarmagan bo'lsa ham ko'rinadigan bo'ladi. */
  async releasedIds(entity: SearchEntity, after: Date, until: Date): Promise<string[]> {
    if (entity !== 'track' && entity !== 'album' && entity !== 'video') return [];
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM ${this.table(entity)} WHERE release_at > ${after} AND release_at <= ${until} LIMIT 5000`);
    return rows.map((r) => r.id);
  }

  async syncChanged(ctx: JobContext): Promise<Record<string, number>> {
    if (!this.meili.enabled) return {};
    const now = new Date();
    const out: Record<string, number> = {};
    for (const entity of SEARCH_ENTITIES) {
      const raw = await this.redis.get(searchCursorKey(entity));
      if (!raw) {
        // Birinchi ishga tushish: to'liq qayta indekslash (API bilan bir xil swap usuli).
        out[entity] = await this.index.reindex(entity);
        await this.redis.set(searchCursorKey(entity), now.toISOString());
        continue;
      }
      let cursor = new Date(raw);
      const released = await this.releasedIds(entity, cursor, now);
      for (let i = 0; i < released.length; i += SYNC_BATCH)
        await this.index.upsert(entity, released.slice(i, i + SYNC_BATCH));
      let total = released.length;
      for (let i = 0; i < MAX_BATCHES; i++) {
        const rows = await this.changedIds(entity, cursor, now, SYNC_BATCH);
        if (rows.length)
          await this.index.upsert(
            entity,
            rows.map((r) => r.id),
          );
        total += rows.length;
        if (rows.length < SYNC_BATCH) {
          cursor = now;
          break;
        }
        // Bir xil vaqtli yozuvlar chegarada yo'qolmasin: 1 ms orqaga (takror — idempotent upsert).
        const last = new Date(rows[rows.length - 1].at);
        const back = new Date(last.getTime() - 1);
        cursor = back > cursor ? back : last;
      }
      await this.redis.set(searchCursorKey(entity), cursor.toISOString());
      out[entity] = total;
      if (total) this.metrics.searchDocuments.inc({ index: entity, op: 'upsert' }, total);
    }
    ctx.log.info(out, 'qidiruv indeksi sinxronlandi');
    return out;
  }
}
