import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { JOBS, SEARCH_ENTITY_TYPES, type JobPayload, type SearchEntityType } from '@zornavo/shared';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { REDIS } from '../../../api/src/redis/redis.module';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { WorkerMetrics } from '../common/metrics';
import { ENTITY_DEFS } from './documents';
import { MeiliClient } from './meili.client';

const PAGE = 500;
const SYNC_BATCH = 1000;
const cursorKey = (t: SearchEntityType) => `search:sync:cursor:${t}`;

/**
 * search-index navbati: katalogni Meilisearch'ga sinxronlash.
 * - `index-entity`: bitta obyekt (API o'zgarishdan keyin qo'yadi) — ko'rinadigan bo'lsa upsert, aks holda o'chirish.
 * - `sync-changed` (har 5 daqiqa): `updated_at` kursori bo'yicha o'zgarganlar + reliz vaqti kelganlar —
 *   API vazifa qo'ymasa ham indeks yangilanadi (outbox o'rniga kursor).
 * - `reindex-all`: vaqtinchalik indeksga to'liq yozib, `swap-indexes` bilan almashtirish (uzilishsiz).
 */
@Injectable()
export class SearchProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meili: MeiliClient,
    private readonly metrics: WorkerMetrics,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.indexEntity]: (d) => this.indexEntity(d),
      [JOBS.syncChanged]: (_d, ctx) => this.syncChanged(ctx),
      [JOBS.reindexAll]: (d, ctx) => this.reindexAll(d, ctx),
    };
  }

  /** id'lar bo'yicha: ko'rinadiganlar upsert, qolganlari indeksdan o'chiriladi. */
  async syncIds(type: SearchEntityType, ids: string[], index = ENTITY_DEFS[type].index): Promise<{ upserted: number; deleted: number }> {
    if (!ids.length) return { upserted: 0, deleted: 0 };
    const def = ENTITY_DEFS[type];
    const docs = await def.load(this.prisma, ids, new Date());
    const present = new Set(docs.map((d) => d.id));
    const gone = ids.filter((id) => !present.has(id));
    if (docs.length) {
      await this.meili.waitTask(await this.meili.addDocuments(index, docs));
      this.metrics.searchDocuments.inc({ index: def.index, op: 'upsert' }, docs.length);
    }
    if (gone.length) {
      await this.meili.waitTask(await this.meili.deleteDocuments(index, gone));
      this.metrics.searchDocuments.inc({ index: def.index, op: 'delete' }, gone.length);
    }
    return { upserted: docs.length, deleted: gone.length };
  }

  async indexEntity(d: JobPayload<typeof JOBS.indexEntity>): Promise<{ upserted: number; deleted: number }> {
    if (d.op === 'delete') {
      await this.meili.waitTask(await this.meili.deleteDocuments(ENTITY_DEFS[d.entityType].index, [d.entityId]));
      this.metrics.searchDocuments.inc({ index: ENTITY_DEFS[d.entityType].index, op: 'delete' });
      return { upserted: 0, deleted: 1 };
    }
    return this.syncIds(d.entityType, [d.entityId]);
  }

  async ensureIndex(type: SearchEntityType, index = ENTITY_DEFS[type].index): Promise<void> {
    if (!(await this.meili.getIndex(index))) await this.meili.waitTask(await this.meili.createIndex(index));
    await this.meili.waitTask(await this.meili.updateSettings(index, ENTITY_DEFS[type].settings));
  }

  async syncChanged(ctx: JobContext): Promise<Record<string, number>> {
    const now = new Date();
    const out: Record<string, number> = {};
    for (const type of SEARCH_ENTITY_TYPES) {
      const raw = await this.redis.get(cursorKey(type));
      if (!raw) {
        // Birinchi ishga tushish: indeks va sozlamalar, keyin to'liq qayta indekslash shu vazifa ichida.
        await this.ensureIndex(type);
        const n = await this.fill(type, ENTITY_DEFS[type].index);
        await this.redis.set(cursorKey(type), now.toISOString());
        out[type] = n;
        continue;
      }
      let cursor = new Date(raw);
      let total = 0;
      // Bitta ishga tushishda ko'pi bilan 10 partiya; qolgani keyingi safar (kursor saqlanadi).
      for (let i = 0; i < 10; i++) {
        const rows = await ENTITY_DEFS[type].changed(this.prisma, cursor, now, SYNC_BATCH);
        if (rows.length) await this.syncIds(type, [...new Set(rows.map((r) => r.id))]);
        total += rows.length;
        if (rows.length < SYNC_BATCH) {
          cursor = now;
          break;
        }
        // Partiya chegarasidagi bir xil updatedAt'li yozuvlar yo'qolmasin: 1 ms orqaga (takror — idempotent),
        // lekin oldinga siljish bo'lmasa (1000+ bir xil vaqt) — aniq qiymat.
        const last = rows[rows.length - 1].updatedAt;
        const back = new Date(last.getTime() - 1);
        cursor = back > cursor ? back : last;
      }
      await this.redis.set(cursorKey(type), cursor.toISOString());
      out[type] = total;
    }
    ctx.log.info(out, 'qidiruv indeksi sinxronlandi');
    return out;
  }

  private async fill(type: SearchEntityType, index: string): Promise<number> {
    let after: string | null = null;
    let total = 0;
    const def = ENTITY_DEFS[type];
    for (;;) {
      const ids = await def.pageIds(this.prisma, after, PAGE, new Date());
      if (!ids.length) break;
      const docs = await def.load(this.prisma, ids, new Date());
      if (docs.length) await this.meili.waitTask(await this.meili.addDocuments(index, docs), 300_000);
      total += docs.length;
      this.metrics.searchDocuments.inc({ index: def.index, op: 'upsert' }, docs.length);
      after = ids[ids.length - 1];
      if (ids.length < PAGE) break;
    }
    return total;
  }

  async reindexAll(d: JobPayload<typeof JOBS.reindexAll>, ctx: JobContext): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const type of d.entityTypes ?? SEARCH_ENTITY_TYPES) {
      const live = ENTITY_DEFS[type].index;
      const tmp = `${live}_reindex`;
      await this.meili.waitTask(await this.meili.deleteIndex(tmp));
      await this.ensureIndex(type, tmp);
      const started = new Date();
      out[type] = await this.fill(type, tmp);
      await this.ensureIndex(type, live);
      await this.meili.waitTask(await this.meili.swapIndexes(live, tmp));
      await this.meili.waitTask(await this.meili.deleteIndex(tmp));
      // To'liq indekslash davomida o'zgarganlar keyingi sync-changed'da qayta olinadi.
      await this.redis.set(cursorKey(type), started.toISOString());
    }
    ctx.log.info(out, 'qidiruv indeksi to\'liq qayta qurildi');
    return out;
  }
}
