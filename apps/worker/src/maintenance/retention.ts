import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Logger } from 'pino';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { errorMessage } from '../common/errors';
import { LOGGER } from '../common/logger';
import { WorkerMetrics } from '../common/metrics';
import { StorageService } from '../common/storage.service';

const BATCH = 5000;
const days = (n: number) => new Date(Date.now() - n * 86400_000);
const hours = (n: number) => new Date(Date.now() - n * 3600_000);

/** HLS papkasi (playlist bilan bir papkadagi segmentlar) — `.../<quality>/index.m3u8` → `.../<quality>/`. */
export const folderOf = (key: string) => `${key.split('/').slice(0, -1).join('/')}/`;

/**
 * Saqlash muddatlari (docs/DB.md §5a, `retention_policy` sozlamasi), offline litsenziyalar va yetim fayllar.
 * O'chirishlar kichik partiyalarda (uzoq qulf va WAL portlashi yo'q). `dryRun` — faqat sanaydi.
 */
@Injectable()
export class RetentionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly metrics: WorkerMetrics,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `DELETE ... WHERE id IN (SELECT id ... LIMIT n)` takrorlanadi. Jadval/ustun nomlari kod ichidan (foydalanuvchi kiritmaydi). */
  private async batchDelete(table: string, where: Prisma.Sql, dryRun: boolean): Promise<number> {
    if (dryRun) {
      const [{ n }] = await this.prisma.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`SELECT count(*) AS n FROM ${Prisma.raw(`"${table}"`)} WHERE ${where}`,
      );
      return Number(n);
    }
    let total = 0;
    for (;;) {
      const n = await this.prisma.$executeRaw(
        Prisma.sql`DELETE FROM ${Prisma.raw(`"${table}"`)} WHERE id IN (SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE ${where} LIMIT ${BATCH})`,
      );
      total += n;
      if (n < BATCH) break;
    }
    if (total) this.metrics.retentionRows.inc({ table, action: 'delete' }, total);
    return total;
  }

  private async batchUpdate(
    table: string,
    set: Prisma.Sql,
    where: Prisma.Sql,
    dryRun: boolean,
  ): Promise<number> {
    if (dryRun) {
      const [{ n }] = await this.prisma.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`SELECT count(*) AS n FROM ${Prisma.raw(`"${table}"`)} WHERE ${where}`,
      );
      return Number(n);
    }
    let total = 0;
    for (;;) {
      const n = await this.prisma.$executeRaw(
        Prisma.sql`UPDATE ${Prisma.raw(`"${table}"`)} SET ${set} WHERE id IN (SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE ${where} LIMIT ${BATCH})`,
      );
      total += n;
      if (n < BATCH) break;
    }
    if (total) this.metrics.retentionRows.inc({ table, action: 'strip' }, total);
    return total;
  }

  async retention(dryRun = false): Promise<Record<string, number>> {
    const p = await this.settings.get('retention_policy');
    const out: Record<string, number> = {};
    out.otp_codes = await this.batchDelete(
      'otp_codes',
      Prisma.sql`created_at < ${days(p.otpCodesDays)}`,
      dryRun,
    );
    out.sms_logs = await this.batchDelete(
      'sms_logs',
      Prisma.sql`created_at < ${days(p.smsLogsDays)}`,
      dryRun,
    );
    out.notifications = await this.batchDelete(
      'notifications',
      Prisma.sql`created_at < ${days(p.notificationsDays)}`,
      dryRun,
    );
    out.idempotency_keys = await this.batchDelete(
      'idempotency_keys',
      Prisma.sql`expires_at < now()`,
      dryRun,
    );
    const payCut = days(p.paymentRawPayloadDays);
    // Summalar va holat qoladi; provayderning xom javobi (karta niqobi, telefon va h.k.) olib tashlanadi.
    out.payments_raw = await this.batchUpdate(
      'payments',
      Prisma.sql`raw_payload = NULL`,
      Prisma.sql`created_at < ${payCut} AND raw_payload IS NOT NULL`,
      dryRun,
    );
    out.payment_events_payload = await this.batchUpdate(
      'payment_events',
      Prisma.sql`payload = '{}'::jsonb`,
      Prisma.sql`created_at < ${payCut} AND payload <> '{}'::jsonb`,
      dryRun,
    );
    out.refunds_raw = await this.batchUpdate(
      'refunds',
      Prisma.sql`raw_payload = NULL`,
      Prisma.sql`created_at < ${payCut} AND raw_payload IS NOT NULL`,
      dryRun,
    );
    out.fiscal_receipts_raw = await this.batchUpdate(
      'fiscal_receipts',
      Prisma.sql`raw_payload = NULL`,
      Prisma.sql`created_at < ${payCut} AND raw_payload IS NOT NULL`,
      dryRun,
    );
    out.data_exports = await this.expireDataExports(p.dataExportDays, dryRun);
    this.logger.info({ dryRun, ...out }, 'retention bajarildi');
    return out;
  }

  /** Muddati o'tgan ma'lumot eksporti arxivlari (maxfiy bucket) o'chiriladi. */
  private async expireDataExports(keepDays: number, dryRun: boolean): Promise<number> {
    const reqs = await this.prisma.dataRequest.findMany({
      where: {
        type: 'export',
        status: 'completed',
        resultAssetId: { not: null },
        processedAt: { lt: days(keepDays) },
      },
      select: { id: true, resultAssetId: true },
      take: 500,
    });
    if (dryRun) return reqs.length;
    let n = 0;
    for (const r of reqs) {
      const asset = await this.prisma.mediaAsset.findUnique({
        where: { id: r.resultAssetId! },
        select: { id: true, bucket: true, storageKey: true, deletedAt: true },
      });
      if (asset && !asset.deletedAt) {
        await this.storage.delete(asset.bucket, asset.storageKey);
        await this.prisma.mediaAsset.update({
          where: { id: asset.id },
          data: { status: 'deleted', deletedAt: new Date() },
        });
      }
      await this.prisma.dataRequest.update({
        where: { id: r.id },
        data: { resultAssetId: null, notes: 'export archive expired' },
      });
      n++;
    }
    return n;
  }

  /**
   * Offline yuklamalar: litsenziya muddati o'tganlari `expired`; Premium tugagan foydalanuvchilarniki `revoked`
   * (`offline_requires_premium` yoqilgan va "hamma bepul" rejimi o'chiq bo'lsa).
   */
  async expireDownloads(): Promise<{ expired: number; revoked: number }> {
    const now = new Date();
    const expired = await this.prisma.download.updateMany({
      where: { status: { in: ['active', 'pending'] }, licenseExpiresAt: { lt: now } },
      data: { status: 'expired' },
    });
    let revoked = 0;
    const [requiresPremium, allFree] = await Promise.all([
      this.settings.get('offline_requires_premium'),
      this.settings.get('all_free_mode'),
    ]);
    if (requiresPremium && !allFree) {
      const r = await this.prisma.download.updateMany({
        where: {
          status: 'active',
          user: { OR: [{ premiumUntil: null }, { premiumUntil: { lt: now } }] },
        },
        data: { status: 'revoked', revokedAt: now },
      });
      revoked = r.count;
    }
    if (expired.count || revoked)
      this.metrics.retentionRows.inc(
        { table: 'downloads', action: 'expire' },
        expired.count + revoked,
      );
    return { expired: expired.count, revoked };
  }

  /**
   * Fayllarni tozalash:
   * 1) yuklanmay qolgan (pending_upload, muddati o'tgan) va rad etilgan (failed) yuklamalar;
   * 2) almashtirilgan variantlar (`deleted`, 1 kundan eski) — CDN'dagi HLS papkalari/rasmlar, keyin qatorlar;
   * 3) almashtirilgan klip asl fayllari (`metadata.replacedAt`, 1 kundan eski) — obyekt, HLS papkasi va qator;
   * 4) uploads bucket'dagi DB'da yozuvi yo'q yetim obyektlar.
   */
  async staleUploadsGc(dryRun = false): Promise<Record<string, number>> {
    const { staleUploadHours } = await this.settings.get('retention_policy');
    const cut = hours(staleUploadHours);
    const out = {
      abandoned: 0,
      rejected: 0,
      purgedVariants: 0,
      purgedVideoFiles: 0,
      orphanObjects: 0,
    };

    const abandoned = await this.prisma.mediaAsset.findMany({
      where: {
        status: 'pending_upload',
        deletedAt: null,
        OR: [{ uploadExpiresAt: { lt: cut } }, { uploadExpiresAt: null, createdAt: { lt: cut } }],
      },
      select: { id: true, bucket: true, storageKey: true },
      take: 1000,
    });
    const rejected = await this.prisma.mediaAsset.findMany({
      where: {
        status: 'failed',
        deletedAt: null,
        updatedAt: { lt: cut },
        bucket: this.storage.buckets.uploads,
      },
      select: { id: true, bucket: true, storageKey: true },
      take: 1000,
    });
    out.abandoned = abandoned.length;
    out.rejected = rejected.length;
    if (!dryRun) {
      for (const a of [...abandoned, ...rejected]) {
        await this.storage
          .delete(a.bucket, a.storageKey)
          .catch((err) =>
            this.logger.warn(
              { assetId: a.id, err: errorMessage(err) },
              "obyektni o'chirib bo'lmadi",
            ),
          );
      }
      const ids = [...abandoned, ...rejected].map((a) => a.id);
      if (ids.length)
        await this.prisma.mediaAsset.updateMany({
          where: { id: { in: ids } },
          data: { status: 'deleted', deletedAt: new Date() },
        });
    }

    const VARIANT_KINDS = [
      'audio_stream',
      'video_stream',
      'image_variant',
      'waveform',
      'video_thumbnail',
      'audio_ringtone',
    ] as const;
    const retired = await this.prisma.mediaAsset.findMany({
      where: { status: 'deleted', kind: { in: [...VARIANT_KINDS] }, deletedAt: { lt: days(1) } },
      select: { id: true, kind: true, bucket: true, storageKey: true, encryptionKeyId: true },
      take: 2000,
    });
    out.purgedVariants = retired.length;
    if (!dryRun && retired.length) {
      for (const v of retired) {
        if (v.kind === 'audio_stream' || v.kind === 'video_stream')
          await this.storage.deletePrefix(v.bucket, folderOf(v.storageKey));
        else await this.storage.delete(v.bucket, v.storageKey);
      }
      const keyIds = retired.map((v) => v.encryptionKeyId).filter((k): k is string => Boolean(k));
      await this.prisma.$transaction([
        // video.thumbnailAssetId SetNull; boshqa FK'lar variantlarga ishora qilmaydi.
        this.prisma.mediaAsset.deleteMany({ where: { id: { in: retired.map((v) => v.id) } } }),
        this.prisma.mediaEncryptionKey.deleteMany({
          where: { id: { in: keyIds }, assets: { none: {} } },
        }),
      ]);
      this.metrics.retentionRows.inc({ table: 'media_assets', action: 'purge' }, retired.length);
    }

    const replaced = await this.prisma.mediaAsset.findMany({
      where: {
        status: 'deleted',
        kind: 'video_original',
        deletedAt: { lt: days(1) },
        metadata: { path: ['replacedAt'], not: Prisma.AnyNull },
        videoOriginals: { none: {} },
      },
      select: { id: true, bucket: true, storageKey: true },
      take: 200,
    });
    out.purgedVideoFiles = replaced.length;
    if (!dryRun) {
      for (const a of replaced) {
        await this.storage.deletePrefix(this.storage.buckets.media, `hls/v/${a.id}/`);
        await this.storage.delete(a.bucket, a.storageKey);
        await this.prisma.mediaAsset.deleteMany({ where: { id: a.id, status: 'deleted' } });
      }
      if (replaced.length)
        this.metrics.retentionRows.inc({ table: 'media_assets', action: 'purge' }, replaced.length);
    }

    // Yetim obyektlar (yuklash URL'i olinib, asset yozuvi yo'q bo'lgan yoki allaqachon ko'chirilgan).
    const bucket = this.storage.buckets.uploads;
    let batch: string[] = [];
    const flush = async () => {
      if (!batch.length) return;
      const known = new Set(
        (
          await this.prisma.mediaAsset.findMany({
            where: { bucket, storageKey: { in: batch }, status: { not: 'deleted' } },
            select: { storageKey: true },
          })
        ).map((r) => r.storageKey),
      );
      for (const key of batch.filter((k) => !known.has(k))) {
        out.orphanObjects++;
        if (!dryRun) await this.storage.delete(bucket, key);
      }
      batch = [];
    };
    for await (const o of this.storage.list(bucket, 'u/')) {
      if (o.lastModified && o.lastModified > cut) continue;
      batch.push(o.key);
      if (batch.length >= 500) await flush();
    }
    await flush();
    this.logger.info({ dryRun, ...out }, 'fayllar tozalandi');
    return out;
  }
}
