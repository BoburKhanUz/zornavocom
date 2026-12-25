import { Inject, Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createWriteStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createGzip } from 'node:zlib';
import type { Logger } from 'pino';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { WorkerConfig } from '../config/worker-config.service';
import { LOGGER } from '../common/logger';
import { CACHE_PRIVATE, StorageService } from '../common/storage.service';

/** ensure-partitions.sql manzili: env, Docker image (/app/sql) yoki monorepo (apps/api/prisma/sql). */
export function ensurePartitionsSqlPath(): string {
  const candidates = [
    process.env.ENSURE_PARTITIONS_SQL,
    '/app/sql/ensure-partitions.sql',
    resolve(__dirname, '../../../../../../api/prisma/sql/ensure-partitions.sql'), // dist/apps/worker/src/maintenance
    resolve(__dirname, '../../../api/prisma/sql/ensure-partitions.sql'), // src/maintenance (ts-jest)
  ].filter((p): p is string => Boolean(p));
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`ensure-partitions.sql topilmadi: ${candidates.join(', ')}`);
  return found;
}

/** SQL faylidagi `SELECT zv_ensure_monthly_partitions('<jadval>', <orqaga>, <oldinga>);` buyruqlari. */
export function parseEnsureStatements(sql: string, monthsAhead: number): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) =>
      s.replace(
        /(zv_ensure_monthly_partitions\(\s*'[a-z_]+'\s*,\s*\d+\s*,\s*)\d+(\s*\))/i,
        `$1${monthsAhead}$2`,
      ),
    );
}

/** `play_events_2025_11` → 2025-11-01 (UTC). */
export function partitionMonth(name: string, parent: string): Date | null {
  const m = new RegExp(`^${parent}_(\\d{4})_(\\d{2})$`).exec(name);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : null;
}

const PARTITIONED = ['play_events', 'ad_impressions', 'ad_clicks'] as const;

/**
 * Partitsiyalar: oldinga 12 oy yaratish (apps/api/prisma/sql/ensure-partitions.sql — yagona manba) va eski
 * play_events partitsiyalarini arxivlash (CSV.gz → maxfiy bucket) + DETACH + DROP (docs/DB.md §4).
 * DDL faqat migrator roli bilan: `MIGRATE_DATABASE_URL` (prod: zornavo_migrator, PgBouncer session pool).
 */
@Injectable()
export class PartitionMaintenance {
  constructor(
    private readonly config: WorkerConfig,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  private ddlClient(): PrismaClient | null {
    const url =
      this.config.get('MIGRATE_DATABASE_URL') ||
      (this.config.isProduction ? '' : this.config.get('DATABASE_URL'));
    return url ? new PrismaClient({ datasourceUrl: url }) : null;
  }

  async ensure(
    monthsAhead: number,
    workDir: () => Promise<string>,
  ): Promise<{ statements: number; archived: string[]; skipped?: string }> {
    const db = this.ddlClient();
    if (!db) {
      this.logger.warn(
        'MIGRATE_DATABASE_URL berilmagan — partitsiyalar yaratilmadi (deploy migrate.sh yaratadi)',
      );
      return { statements: 0, archived: [], skipped: 'no_migrator_url' };
    }
    try {
      const stmts = parseEnsureStatements(
        await readFile(ensurePartitionsSqlPath(), 'utf8'),
        monthsAhead,
      );
      for (const s of stmts) await db.$executeRawUnsafe(s);
      const archived = await this.archiveOld(db, workDir);
      return { statements: stmts.length, archived };
    } finally {
      await db.$disconnect();
    }
  }

  /** `play_events_hot_months` dan eski partitsiyalar: eksport → tekshiruv → DETACH → DROP. */
  private async archiveOld(db: PrismaClient, workDir: () => Promise<string>): Promise<string[]> {
    const hot = await this.settings.get('play_events_hot_months');
    const now = new Date();
    const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - hot, 1));
    const done: string[] = [];
    for (const parent of PARTITIONED) {
      const parts = await db.$queryRawUnsafe<{ name: string }[]>(
        `SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname = $1 ORDER BY 1`,
        parent,
      );
      for (const { name } of parts) {
        const month = partitionMonth(name, parent);
        if (!month || month >= cutoff) continue;
        const dir = await workDir();
        const file = join(dir, `${name}.csv.gz`);
        const rows = await this.exportPartition(db, name, file);
        const key = `archive/${parent}/${name}.csv.gz`;
        await this.storage.uploadFile(this.storage.buckets.private, key, file, {
          contentType: 'application/gzip',
          cacheControl: CACHE_PRIVATE,
          metadata: { rows: String(rows) },
        });
        const head = await this.storage.head(this.storage.buckets.private, key);
        if (!head || head.size !== (await stat(file)).size)
          throw new Error(`arxiv tekshiruvi o'tmadi: ${key}`);
        await db.$executeRawUnsafe(`ALTER TABLE "${parent}" DETACH PARTITION "${name}"`);
        await db.$executeRawUnsafe(`DROP TABLE "${name}"`);
        this.logger.info({ partition: name, rows, key }, "partitsiya arxivlandi va o'chirildi");
        done.push(name);
      }
    }
    return done;
  }

  /** Partitsiyani sahifalab CSV.gz ga (xotiraga to'liq o'qilmaydi). */
  private async exportPartition(db: PrismaClient, table: string, file: string): Promise<number> {
    if (!/^[a-z_]+_\d{4}_\d{2}$/.test(table)) throw new Error(`noto'g'ri jadval nomi: ${table}`);
    const gz = createGzip();
    const out = createWriteStream(file);
    gz.pipe(out);
    const finished = new Promise<void>((res, rej) => {
      out.on('finish', () => res());
      out.on('error', rej);
    });
    let after: { t: Date; id: string } | null = null;
    let rows = 0;
    let header = false;
    for (;;) {
      const batch: Record<string, unknown>[] = after
        ? await db.$queryRawUnsafe(
            `SELECT * FROM "${table}" WHERE (occurred_at, id) > ($1, $2::uuid) ORDER BY occurred_at, id LIMIT 5000`,
            after.t,
            after.id,
          )
        : await db.$queryRawUnsafe(`SELECT * FROM "${table}" ORDER BY occurred_at, id LIMIT 5000`);
      if (!batch.length) break;
      if (!header) {
        gz.write(`${Object.keys(batch[0]).join(',')}\n`);
        header = true;
      }
      for (const r of batch) gz.write(`${Object.values(r).map(csvCell).join(',')}\n`);
      rows += batch.length;
      const last = batch[batch.length - 1];
      after = { t: last.occurred_at as Date, id: String(last.id) };
      if (batch.length < 5000) break;
    }
    gz.end();
    await finished;
    return rows;
  }
}

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s =
    v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
