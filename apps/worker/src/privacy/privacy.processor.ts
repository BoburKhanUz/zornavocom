import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JOBS, type ParsedJobPayload } from '@zornavo/shared';
import { NotificationsService } from '../../../api/src/notifications/notifications.service';
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { REDIS } from '../../../api/src/redis/redis.module';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { UsersService } from '../../../api/src/users/users.service';
import { WorkerConfig } from '../config/worker-config.service';
import { PermanentJobError, errorMessage } from '../common/errors';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { stableUuid } from '../common/stable-uuid';
import { CACHE_PRIVATE, StorageService } from '../common/storage.service';
import { sha256File } from '../media/media.processor';
import { Mailer } from '../notifications/mailer';
import { normalizeLocale, renderEmail } from '../notifications/templates';
import { maskPhone, renderContractPdf } from './contract-pdf';
import { EXPORT_README, sanitize, toCsv, writeZip } from './export-format';

const PLAY_HISTORY_DAYS = 365;
const PLAY_HISTORY_MAX = 200_000;
const NOTIFICATIONS_MAX = 2_000;

type Section = { name: string; rows: unknown[] };

/**
 * privacy navbati (API `PrivacyService`/admin `JobQueueService` va outbox dispatcheri — `privacyJobSchema` v1,
 * jobId `privacy-<requestId>`):
 * - `export`: foydalanuvchining barcha ma'lumotlari (JSON + har bo'lim CSV) → zip → maxfiy bucket;
 *   imzolangan havola faqat tasdiqlangan emailga yuboriladi (DB'ga yozilmaydi), ilova ichida — xabar.
 * - `delete` (`notBefore` gacha kechiktirilgan): `UsersService.anonymize` (API bilan bir xil mantiq) + so'rov yopiladi.
 * documents navbati (studio `StudioQueueService.documents`, dispatcher):
 * - `contract-pdf`: imzolangan shartnoma PDF'i → maxfiy bucket, imzoga faqat pdf_* ustunlari yoziladi.
 */
@Injectable()
export class PrivacyProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly users: UsersService,
    private readonly storage: StorageService,
    private readonly mailer: Mailer,
    private readonly notifications: NotificationsService,
    private readonly config: WorkerConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.privacyExport]: (d, ctx) => this.dataExport(d, ctx),
      [JOBS.privacyDelete]: (d, ctx) => this.accountDeletion(d, ctx),
      [JOBS.contractPdf]: (d, ctx) => this.contractPdf(d, ctx),
    };
  }

  // ------------------------------------------------------------------ eksport

  /** Bo'limlar: har biri faqat shu foydalanuvchiga tegishli qatorlar. Maxfiy maydonlar `sanitize` da olib tashlanadi. */
  async collect(userId: string): Promise<Section[]> {
    const p = this.prisma;
    const where = { userId };
    const since = new Date(Date.now() - PLAY_HISTORY_DAYS * 86400_000);
    const user = await p.user.findUnique({ where: { id: userId }, omit: { tokenVersion: true } });
    if (!user) throw new PermanentJobError('USER_NOT_FOUND', userId);
    const sections: Section[] = [
      { name: 'profile', rows: [user] },
      {
        name: 'sessions',
        rows: await p.session.findMany({ where, orderBy: { createdAt: 'desc' } }),
      },
      { name: 'devices', rows: await p.device.findMany({ where }) },
      {
        name: 'auth_identities',
        rows: await p.authIdentity.findMany({ where, select: { provider: true, createdAt: true } }),
      },
      { name: 'telegram_chat', rows: await p.telegramChat.findMany({ where }) },
      {
        name: 'notification_preferences',
        rows: await p.notificationPreference.findMany({ where }),
      },
      {
        name: 'liked_tracks',
        rows: await p.trackLike.findMany({
          where,
          select: { trackId: true, createdAt: true, track: { select: { title: true } } },
        }),
      },
      { name: 'liked_albums', rows: await p.albumLike.findMany({ where }) },
      { name: 'liked_playlists', rows: await p.playlistLike.findMany({ where }) },
      { name: 'liked_videos', rows: await p.videoLike.findMany({ where }) },
      {
        name: 'followed_artists',
        rows: await p.artistFollow.findMany({
          where,
          select: { artistId: true, createdAt: true, artist: { select: { name: true } } },
        }),
      },
      {
        name: 'playlists',
        rows: await p.playlist.findMany({
          where: { ownerUserId: userId },
          select: {
            id: true,
            title: true,
            description: true,
            visibility: true,
            createdAt: true,
            tracks: { select: { trackId: true, addedAt: true } },
          },
        }),
      },
      { name: 'comments', rows: await p.comment.findMany({ where }) },
      { name: 'shares', rows: await p.share.findMany({ where }) },
      { name: 'search_history', rows: await p.searchHistory.findMany({ where }) },
      { name: 'downloads', rows: await p.download.findMany({ where }) },
      {
        name: 'subscriptions',
        rows: await p.subscription.findMany({ where, omit: { metadata: true } }),
      },
      { name: 'payments', rows: await p.payment.findMany({ where, omit: { rawPayload: true } }) },
      { name: 'payment_methods', rows: await p.paymentMethod.findMany({ where }) },
      { name: 'support_tickets', rows: await p.supportTicket.findMany({ where }) },
      { name: 'data_requests', rows: await p.dataRequest.findMany({ where }) },
      {
        name: 'contract_signatures',
        rows: await p.contractSignature.findMany({
          where: { signerUserId: userId },
          omit: { eimzoSignature: true, eimzoCertificate: true, otpCodeId: true },
        }),
      },
      {
        name: 'notifications',
        rows: await p.notification.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: NOTIFICATIONS_MAX,
        }),
      },
      {
        name: 'play_history',
        rows: await p.playEvent.findMany({
          where: { userId, occurredAt: { gte: since } },
          select: {
            occurredAt: true,
            trackId: true,
            albumId: true,
            source: true,
            platform: true,
            durationListenedMs: true,
            skipped: true,
            countryCode: true,
            city: true,
          },
          orderBy: { occurredAt: 'desc' },
          take: PLAY_HISTORY_MAX,
        }),
      },
    ];
    return sections.map((s) => ({ name: s.name, rows: s.rows.map(sanitize) }));
  }

  async dataExport(
    d: ParsedJobPayload<typeof JOBS.privacyExport>,
    ctx: JobContext,
  ): Promise<{ status: string; assetId?: string }> {
    const req = await this.prisma.dataRequest.findUnique({ where: { id: d.requestId } });
    if (!req || req.type !== 'export')
      throw new PermanentJobError('DATA_REQUEST_NOT_FOUND', d.requestId);
    // Arxiv tayyor, lekin oldingi urinish xabar yuborishda uzilgan bo'lishi mumkin (SMTP xatosi) — xabarni yakunlaymiz
    // (takror yuborilmaydi: dedupeKey va Redis NX kaliti).
    if (req.status === 'completed') {
      if (req.userId && req.resultAssetId && req.expiresAt && req.expiresAt > new Date())
        await this.announceExport(req.id, req.userId, req.expiresAt);
      return { status: req.status };
    }
    if (req.status === 'cancelled' || req.status === 'rejected') return { status: req.status };
    if (!req.userId) throw new PermanentJobError('DATA_REQUEST_NO_USER', d.requestId);
    await this.prisma.dataRequest.update({ where: { id: req.id }, data: { status: 'processing' } });

    const sections = await this.collect(req.userId);
    const dir = await ctx.workDir();
    const file = join(dir, 'export.zip');
    const generatedAt = new Date().toISOString();
    const json = JSON.stringify(
      {
        generatedAt,
        userId: req.userId,
        sections: Object.fromEntries(sections.map((s) => [s.name, s.rows])),
      },
      null,
      2,
    );
    await writeZip(file, [
      { name: 'README.txt', content: EXPORT_README },
      { name: 'data.json', content: json },
      ...sections
        .filter((s) => s.rows.length)
        .map((s) => ({ name: `csv/${s.name}.csv`, content: toCsv(s.rows.map(flattenRow)) })),
    ]);
    const { dataExportDays } = await this.settings.get('retention_policy');
    const assetId = stableUuid(`data-export:${req.id}`);
    const key = `exports/${req.userId}/${req.id}.zip`;
    const size = (await stat(file)).size;
    await this.storage.uploadFile(this.storage.buckets.private, key, file, {
      contentType: 'application/zip',
      cacheControl: CACHE_PRIVATE,
    });
    const sha = await sha256File(file);
    const expiresAt = new Date(Date.now() + dataExportDays * 86400_000);
    await this.prisma.$transaction([
      this.prisma.mediaAsset.upsert({
        where: { id: assetId },
        create: {
          id: assetId,
          kind: 'document',
          usage: 'data_export',
          status: 'ready',
          bucket: this.storage.buckets.private,
          storageKey: key,
          mimeType: 'application/zip',
          sizeBytes: BigInt(size),
          checksumSha256: sha,
          originalFilename: 'zornavo-data.zip',
          uploadedById: req.userId,
          ownerEntityType: 'user',
          ownerEntityId: req.userId,
          validatedAt: new Date(),
        },
        update: { status: 'ready', sizeBytes: BigInt(size), checksumSha256: sha, deletedAt: null },
      }),
      this.prisma.dataRequest.update({
        where: { id: req.id },
        data: { status: 'completed', resultAssetId: assetId, processedAt: new Date(), expiresAt },
      }),
    ]);

    const emailed = await this.announceExport(req.id, req.userId, expiresAt);
    ctx.log.info(
      { dataRequestId: req.id, sizeBytes: size, sections: sections.length, emailed },
      "ma'lumotlar eksporti tayyor",
    );
    return { status: 'completed', assetId };
  }

  /** "Arxiv tayyor" xabari: ilova ichida/push va email. Qayta chaqirilsa takrorlanmaydi. Email yuborilgan bo'lsa `true`. */
  private async announceExport(
    requestId: string,
    userId: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const key = `exports/${userId}/${requestId}.zip`;
    // Havola: S3 presign maksimal 7 kun; eksport muddati qisqaroq bo'lsa — shu muddat.
    const ttl = Math.min(Math.round((expiresAt.getTime() - Date.now()) / 1000), 7 * 86400);
    const days = Math.max(1, Math.round(ttl / 86400));
    // Ilova ichida (va push) — havolasiz: yuklab olish sozlamalar sahifasidan (API imzolangan havola beradi).
    // Emaildan OLDIN: SMTP uzilsa ham foydalanuvchi xabarni ko'radi.
    await this.notifications.notify(userId, {
      type: 'system',
      titleKey: 'notifications.data_export_ready',
      params: { days, link: `${this.config.get('PUBLIC_WEB_URL')}/settings/privacy` },
      data: { route: '/settings/privacy', dataRequestId: requestId },
      channels: ['push'],
      dedupeKey: `data-export:${requestId}`,
    });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerifiedAt: true, locale: true },
    });
    let emailed = false;
    if (user?.email && user.emailVerifiedAt && this.mailer.isConfigured()) {
      const sentKey = `privacy:export-mail:${requestId}`;
      if (await this.redis.set(sentKey, '1', 'EX', 30 * 86400, 'NX')) {
        try {
          const link = await this.storage.presignGet(
            this.storage.buckets.private,
            key,
            ttl,
            'zornavo-data.zip',
          );
          const mail = renderEmail(
            'notifications.data_export_ready',
            user.locale,
            { days, link: '' },
            link,
            { webUrl: this.config.get('PUBLIC_WEB_URL') },
          );
          await this.mailer.send({ to: user.email, ...mail });
          emailed = true;
        } catch (err) {
          await this.redis.del(sentKey);
          throw err;
        }
      }
    }
    return emailed;
  }

  // ------------------------------------------------------------------ o'chirish

  async accountDeletion(
    d: ParsedJobPayload<typeof JOBS.privacyDelete>,
    ctx: JobContext,
  ): Promise<{ status: string }> {
    const req = await this.prisma.dataRequest.findUnique({ where: { id: d.requestId } });
    if (!req || req.type !== 'delete')
      throw new PermanentJobError('DATA_REQUEST_NOT_FOUND', d.requestId);
    if (req.status !== 'pending' && req.status !== 'processing') return { status: req.status };
    // Grace muddati: so'rovdagi `expiresAt` (API: notBefore) va payload `notBefore`. Erta kelgan vazifa hech narsa
    // qilmaydi — muddat kelgach outbox dispatcheri qayta qo'yadi.
    const notBefore = Math.max(new Date(d.notBefore).getTime(), req.expiresAt?.getTime() ?? 0);
    if (notBefore > Date.now() + 1000) return { status: 'deferred' };
    if (!req.userId) {
      await this.prisma.dataRequest.update({
        where: { id: req.id },
        data: { status: 'completed', processedAt: new Date() },
      });
      return { status: 'completed' };
    }
    const user = await this.prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, status: true, email: true, emailVerifiedAt: true, locale: true },
    });
    if (!user) throw new PermanentJobError('USER_NOT_FOUND', req.userId);
    // Shartli: foydalanuvchi shu orada o'chirishni bekor qilgan bo'lsa (status `cancelled`) — anonimlashtirilmaydi.
    const claimed = await this.prisma.dataRequest.updateMany({
      where: { id: req.id, status: { in: ['pending', 'processing'] } },
      data: { status: 'processing' },
    });
    if (claimed.count === 0) return { status: 'cancelled' };

    // Kontakt ma'lumotlari o'chirilishidan oldin tasdiq xati (bir marta).
    if (
      user.status !== 'deleted' &&
      user.email &&
      user.emailVerifiedAt &&
      this.mailer.isConfigured()
    ) {
      if (await this.redis.set(`privacy:delete-mail:${req.id}`, '1', 'EX', 30 * 86400, 'NX')) {
        try {
          await this.mailer.send({
            to: user.email,
            ...renderEmail('notifications.account_deleted', user.locale, {}, null, {
              webUrl: this.config.get('PUBLIC_WEB_URL'),
            }),
          });
        } catch (err) {
          ctx.log.warn(
            { dataRequestId: req.id, err: errorMessage(err) },
            "o'chirish xatini yuborib bo'lmadi",
          );
        }
      }
    }
    if (user.status !== 'deleted') await this.users.anonymize(user.id);
    // Faol obunalar avtomatik yangilanmasin (to'lov yozuvlari qonuniy saqlanadi).
    await this.prisma.subscription.updateMany({
      where: { userId: user.id, status: { in: ['active', 'trialing', 'past_due', 'paused'] } },
      data: {
        autoRenew: false,
        cancelAtPeriodEnd: true,
        canceledAt: new Date(),
        cancelReason: 'account_deleted',
      },
    });
    await this.prisma.download.updateMany({
      where: { userId: user.id, status: { in: ['active', 'pending'] } },
      data: { status: 'revoked', revokedAt: new Date() },
    });
    await this.prisma.dataRequest.update({
      where: { id: req.id },
      data: { status: 'completed', processedAt: new Date() },
    });
    ctx.log.info({ dataRequestId: req.id }, 'akkaunt anonimlashtirildi');
    return { status: 'completed' };
  }

  // ------------------------------------------------------------------ shartnoma PDF

  async contractPdf(
    d: ParsedJobPayload<typeof JOBS.contractPdf>,
    ctx: JobContext,
  ): Promise<{ status: string; key?: string }> {
    const sig = await this.prisma.contractSignature.findUnique({
      where: { id: d.signatureId },
      include: {
        version: { include: { template: true, texts: true } },
        signer: { select: { displayName: true } },
        artist: { select: { name: true } },
        label: { select: { name: true } },
      },
    });
    if (!sig) throw new PermanentJobError('SIGNATURE_NOT_FOUND', d.signatureId);
    if (sig.pdfStorageKey) return { status: 'exists', key: sig.pdfStorageKey };
    const locale = normalizeLocale(sig.locale);
    // Imzolangan matn — imzodagi xesh bilan mos keladigan til varianti (boshqasi emas).
    const text =
      sig.version.texts.find((t) => t.sha256 === sig.textSha256) ??
      sig.version.texts.find((t) => t.locale === sig.locale);
    if (!text) throw new PermanentJobError('CONTRACT_TEXT_NOT_FOUND', sig.versionId);
    if (text.sha256 !== sig.textSha256)
      throw new PermanentJobError('CONTRACT_TEXT_HASH_MISMATCH', sig.id);
    const titles = (sig.version.template.titleI18n ?? {}) as Record<string, string>;
    const pdf = await renderContractPdf(
      {
        locale,
        title: titles[locale] ?? titles['uz-Latn'] ?? sig.version.template.code,
        version: sig.version.version,
        body: text.body,
        textSha256: sig.textSha256,
        signatureId: sig.id,
        signerName: sig.signer.displayName,
        onBehalfOf: sig.artist?.name ?? sig.label?.name ?? null,
        method: sig.method,
        signedAt: sig.signedAt,
        ip: sig.ip,
        signerPhoneMasked: maskPhone(sig.signerPhone),
      },
      { regular: this.config.get('PDF_FONT_REGULAR'), bold: this.config.get('PDF_FONT_BOLD') },
    );
    const sha = createHash('sha256').update(pdf).digest('hex');
    const key = `contracts/${sig.signerUserId}/${sig.id}.pdf`;
    const assetId = stableUuid(`contract-pdf:${sig.id}`);
    await this.storage.putBuffer(this.storage.buckets.private, key, pdf, {
      contentType: 'application/pdf',
      cacheControl: CACHE_PRIVATE,
    });
    await this.prisma.$transaction([
      this.prisma.mediaAsset.upsert({
        where: { id: assetId },
        create: {
          id: assetId,
          kind: 'document',
          usage: 'contract',
          status: 'ready',
          bucket: this.storage.buckets.private,
          storageKey: key,
          mimeType: 'application/pdf',
          sizeBytes: BigInt(pdf.length),
          checksumSha256: sha,
          originalFilename: `contract-${sig.id}.pdf`,
          ownerEntityType: 'contract_signature',
          ownerEntityId: sig.id,
          validatedAt: new Date(),
          metadata: { textSha256: sig.textSha256 } as Prisma.InputJsonValue,
        },
        update: { status: 'ready', sizeBytes: BigInt(pdf.length), checksumSha256: sha },
      }),
      // Imzo o'zgarmas (trigger): faqat pdf_* ustunlariga ruxsat, va faqat bo'sh bo'lsa.
      this.prisma.contractSignature.updateMany({
        where: { id: sig.id, pdfStorageKey: null },
        data: { pdfAssetId: assetId, pdfStorageKey: key, pdfSha256: sha },
      }),
    ]);
    ctx.log.info({ signatureId: sig.id, sizeBytes: pdf.length }, 'shartnoma PDF yaratildi');
    return { status: 'created', key };
  }
}

/** CSV uchun: ichki obyektlar JSON matn sifatida (csvCell buni qiladi), qolgani o'zgarmaydi. */
function flattenRow(r: unknown): Record<string, unknown> {
  return r && typeof r === 'object' && !Array.isArray(r)
    ? (r as Record<string, unknown>)
    : { value: r };
}
