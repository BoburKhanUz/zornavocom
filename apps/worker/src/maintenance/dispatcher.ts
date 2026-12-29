import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JOBS } from '@zornavo/shared';
import { CatalogInvalidationService } from '../../../api/src/discovery/common/catalog-invalidation.service';
import {
  publishReadyVideos,
  settleReplacement,
} from '../../../api/src/media-extras/video-lifecycle';
import { notificationJobFromRow } from '../../../api/src/notifications/notification-job';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { QueueService } from '../common/queues';

const LIMIT = 500;
const sec = (n: number) => new Date(Date.now() - n * 1000);

/**
 * Outbox dispatcher (har daqiqa): DB holatidan vazifalarni topib navbatga qo'yadi. API vazifani o'zi qo'ymasa ham
 * (yoki Redis vaqtincha ishlamagan bo'lsa) hech narsa yo'qolmaydi. Deterministik jobId — dublikat yo'q.
 */
@Injectable()
export class OutboxDispatcher {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogInvalidationService,
  ) {}

  async run(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    out.assets = await this.assets();
    out.ringtones = await this.ringtones();
    out.notifications = await this.notifications();
    out.goLive = await this.goLive();
    out.releases = await this.releases();
    out.campaigns = await this.campaigns();
    out.dataRequests = await this.dataRequests();
    out.contracts = await this.contracts();
    return out;
  }

  /** Yuklangan (uploaded) fayllar → process-asset; 3 soatdan beri `processing` (yo'qolgan vazifa) → qayta. */
  private async assets(): Promise<number> {
    const kinds = ['audio_original', 'image_original', 'video_original'] as const;
    const uploaded = await this.prisma.mediaAsset.findMany({
      where: {
        status: 'uploaded',
        kind: { in: [...kinds] },
        deletedAt: null,
        updatedAt: { lt: sec(5) },
      },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take: LIMIT,
    });
    const stuck = await this.prisma.mediaAsset.findMany({
      where: {
        status: 'processing',
        kind: { in: [...kinds] },
        deletedAt: null,
        updatedAt: { lt: sec(3 * 3600) },
      },
      select: { id: true },
      take: 50,
    });
    const hour = new Date().toISOString().slice(0, 13).replace(/\D/g, '');
    await this.queues.addBulk(JOBS.processAsset, [
      ...uploaded.map((a) => ({ data: { assetId: a.id } })),
      ...stuck.map((a) => ({
        data: { assetId: a.id },
        opts: { jobId: `asset-${a.id}-retry-${hour}` },
      })),
    ]);
    return uploaded.length + stuck.length;
  }

  /** Kesmasi (audio_ringtone) yo'q ringtonlar, manba audio tayyor bo'lsa. */
  private async ringtones(): Promise<number> {
    const rows = await this.prisma.$queryRaw<
      { id: string; start_ms: number | null; duration_ms: number }[]
    >(Prisma.sql`
      SELECT r.id, r.start_ms, r.duration_ms FROM ringtones r
      LEFT JOIN media_assets ra ON ra.id = r.audio_asset_id
      LEFT JOIN tracks t ON t.id = r.track_id
      LEFT JOIN media_assets ta ON ta.id = t.audio_asset_id
      WHERE r.deleted_at IS NULL
        AND COALESCE(CASE WHEN ra.kind = 'audio_original' THEN ra.status END, ta.status) = 'ready'
        AND NOT EXISTS (
          SELECT 1 FROM media_assets v WHERE v.kind = 'audio_ringtone' AND v.deleted_at IS NULL AND v.metadata->>'ringtoneId' = r.id::text
        )
      ORDER BY r.created_at LIMIT ${LIMIT}`);
    await this.queues.addBulk(
      JOBS.generateRingtone,
      // jobId'da bo'lak ham bor: admin bo'lakni o'zgartirsa, tugagan eski vazifa yangisini to'sib qo'ymaydi.
      rows.map((r) => ({
        data: { ringtoneId: r.id },
        opts: { jobId: `ringtone-${r.id}-${r.start_ms ?? 0}-${r.duration_ms}` },
      })),
    );
    return rows.length;
  }

  /**
   * Yetkazilmagan bildirishnomalar: API yozgan `pending` yetkazishlar, yoki umuman yetkazish qatori yo'q
   * (oxirgi 1 soat ichida yaratilgan) tranzaksion turlar. Reliz/kampaniya o'z fan-out'ida yetkaziladi.
   */
  private async notifications(): Promise<number> {
    const pending = await this.prisma.notificationDelivery.findMany({
      where: { status: 'pending', createdAt: { lt: sec(30) } },
      select: { notificationId: true },
      distinct: ['notificationId'],
      take: LIMIT,
    });
    const orphan = await this.prisma.notification.findMany({
      where: {
        createdAt: { gte: sec(3600), lt: sec(30) },
        campaignId: null,
        type: { notIn: ['new_release', 'marketing'] },
        deliveries: { none: {} },
      },
      select: { id: true },
      take: LIMIT,
    });
    const ids = [...new Set([...pending.map((p) => p.notificationId), ...orphan.map((o) => o.id)])];
    if (!ids.length) return 0;
    // Bir xil `deliver` kontrakti (API NotificationsService bilan): kanallar bo'sh — worker kutilayotgan
    // yetkazishlar yoki tur bo'yicha standart kanallarni oladi.
    const rows = await this.prisma.notification.findMany({ where: { id: { in: ids } } });
    await this.queues.addBulk(
      JOBS.deliverNotification,
      rows.map((n) => ({ data: notificationJobFromRow(n) })),
    );
    return rows.length;
  }

  /**
   * Reliz go-live: moderatsiyada tasdiqlangan, lekin reliz vaqti kelajakda bo'lgan kontent `scheduled` holatida
   * turadi (tinglovchiga ko'rinmaydi — `visibleTrack` faqat `published`). Vaqti kelganda `published` ga o'tkaziladi,
   * so'ng obyekt keshlari (albom/trek/artist sahifalari, bosh sahifa, chartlar, qidiruv) bekor qilinadi va qidiruv
   * indeksi yangilanadi. Albom treklari: o'z reliz vaqti yo'q bo'lsa albom bilan birga. Idempotent (holat sharti).
   */
  private async goLive(): Promise<number> {
    const albums = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      UPDATE albums SET status = 'published', published_at = COALESCE(published_at, now()), updated_at = now()
      WHERE status = 'scheduled' AND deleted_at IS NULL AND release_at IS NOT NULL AND release_at <= now()
      RETURNING id`);
    const tracks = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      UPDATE tracks t SET status = 'published', published_at = COALESCE(t.published_at, now()), updated_at = now()
      WHERE t.status = 'scheduled' AND t.deleted_at IS NULL
        AND ((t.release_at IS NOT NULL AND t.release_at <= now())
          OR (t.release_at IS NULL AND EXISTS (
                SELECT 1 FROM release_tracks rt JOIN albums a ON a.id = rt.album_id
                WHERE rt.track_id = t.id AND a.status = 'published' AND a.deleted_at IS NULL)))
      RETURNING t.id`);
    const videos = await this.videos();
    if (!albums.length && !tracks.length && !videos.length) return 0;
    const trackIds = tracks.map((t) => t.id);
    const artistRows = trackIds.length
      ? await this.prisma.trackArtist.findMany({
          where: { trackId: { in: trackIds } },
          select: { artistId: true },
          distinct: ['artistId'],
        })
      : [];
    await this.catalog.changed(
      {
        albums: albums.map((a) => a.id),
        tracks: trackIds,
        artists: artistRows.map((a) => a.artistId),
        videos,
      },
      { visibility: true },
    );
    return albums.length + tracks.length + videos.length;
  }

  /**
   * Kliplar: premyera vaqti kelgan yoki fayli tayyor bo'lgan `scheduled` kliplar ochiladi, kutilayotgan fayl
   * almashtirishlari yakunlanadi (odatda buni qayta ishlash vazifasining o'zi qiladi — bu yerda zaxira).
   */
  private async videos(): Promise<string[]> {
    const pending = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT v.id FROM videos v
      LEFT JOIN media_assets a ON a.id::text = v.metadata->'replacement'->>'assetId'
      WHERE v.deleted_at IS NULL AND v.metadata->'replacement'->>'assetId' IS NOT NULL
        AND (a.id IS NULL OR a.deleted_at IS NOT NULL OR a.status IN ('ready', 'failed', 'deleted'))
      LIMIT ${LIMIT}`);
    const changed = new Set<string>();
    for (const { id } of pending)
      if ((await this.prisma.$transaction((tx) => settleReplacement(tx, id))) === 'switched')
        changed.add(id);
    for (const id of await publishReadyVideos(this.prisma)) changed.add(id);
    return [...changed];
  }

  /** Yangi chiqqan relizlar (oxirgi 2 kun) — obunachilarga xabar hali yuborilmagan bo'lsa. */
  private async releases(): Promise<number> {
    const now = new Date();
    const albums = await this.prisma.$queryRaw<
      { id: string; metadata: Prisma.JsonValue }[]
    >(Prisma.sql`
      SELECT id, metadata FROM albums
      WHERE status = 'published' AND deleted_at IS NULL AND published_at >= ${new Date(now.getTime() - 2 * 86400_000)}
        AND (release_at IS NULL OR release_at <= ${now}) AND (metadata->>'followersNotifiedAt') IS NULL
      ORDER BY published_at LIMIT 100`);
    for (const a of albums) {
      await this.queues.add(JOBS.releaseFanout, { targetType: 'album', targetId: a.id });
      const meta =
        a.metadata && typeof a.metadata === 'object' && !Array.isArray(a.metadata)
          ? (a.metadata as Record<string, unknown>)
          : {};
      await this.prisma.album.update({
        where: { id: a.id },
        data: {
          metadata: { ...meta, followersNotifiedAt: now.toISOString() } as Prisma.InputJsonValue,
        },
      });
    }
    return albums.length;
  }

  private async campaigns(): Promise<number> {
    const rows = await this.prisma.pushCampaign.findMany({
      where: { status: 'scheduled', scheduledAt: { lte: new Date() } },
      select: { id: true },
      take: 20,
    });
    await this.queues.addBulk(
      JOBS.sendCampaign,
      rows.map((c) => ({ data: { campaignId: c.id }, opts: { jobId: `campaign-${c.id}-start` } })),
    );
    return rows.length;
  }

  /**
   * Ma'lumot so'rovlari (API `privacy` navbatiga qo'ymagan/yo'qolgan bo'lsa): eksport — darhol; o'chirish —
   * `expires_at` (API: notBefore) yoki `created_at + account_deletion_grace_days` o'tgach. Payload va jobId
   * (`privacy-<id>`) API bilan bir xil — dublikat yo'q.
   */
  private async dataRequests(): Promise<number> {
    const grace = await this.settings.get('account_deletion_grace_days');
    const now = new Date();
    const [exports, deletions] = await Promise.all([
      this.prisma.dataRequest.findMany({
        where: { type: 'export', status: 'pending', userId: { not: null } },
        select: { id: true, userId: true, createdAt: true },
        take: 50,
      }),
      this.prisma.dataRequest.findMany({
        where: {
          type: 'delete',
          status: 'pending',
          userId: { not: null },
          OR: [
            { expiresAt: { lte: now } },
            { expiresAt: null, createdAt: { lte: new Date(now.getTime() - grace * 86400_000) } },
          ],
        },
        select: { id: true, userId: true, createdAt: true },
        take: 50,
      }),
    ]);
    const job = (
      r: { id: string; userId: string | null; createdAt: Date },
      type: 'export' | 'delete',
    ) => ({
      data: {
        version: 1 as const,
        requestId: r.id,
        userId: r.userId!,
        type,
        notBefore: now.toISOString(),
        requestedAt: r.createdAt.toISOString(),
      },
    });
    await this.queues.addBulk(
      JOBS.privacyExport,
      exports.map((r) => job(r, 'export')),
    );
    await this.queues.addBulk(
      JOBS.privacyDelete,
      deletions.map((r) => job(r, 'delete')),
    );
    return exports.length + deletions.length;
  }

  private async contracts(): Promise<number> {
    const rows = await this.prisma.contractSignature.findMany({
      where: { pdfStorageKey: null, revokedAt: null, signedAt: { lt: sec(30) } },
      select: { id: true },
      take: 100,
    });
    await this.queues.addBulk(
      JOBS.contractPdf,
      rows.map((r) => ({ data: { type: 'contract-pdf' as const, signatureId: r.id } })),
    );
    return rows.length;
  }
}
