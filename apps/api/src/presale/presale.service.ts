import { Injectable, Logger } from '@nestjs/common';
import type { Presale, PresaleStatus, Prisma } from '@prisma/client';
import {
  JOBS,
  PRESALE_ERROR_CODES,
  PRESALE_PAY_MORE_MULTIPLIERS,
  type PresaleAdminItem,
  type PresaleCard,
  type PresaleClientPlatform,
  type PresaleLabelDecision,
  type PresaleModerationDecision,
  type PresalePublicConfig,
  type PresalePublicView,
  type PresalePurchaseChannel,
  type PresaleSalesDashboard,
  type PresaleStudioView,
  type PresaleUpdate,
  type PresaleUpsert,
  type SupporterBadge,
  type TrackSummary,
} from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { ProviderRegistry } from '../billing/providers/provider.registry';
import { AppException, Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import type { AuthUser } from '../common/security/auth-user';
import { AppConfig } from '../config/app-config.service';
import { EntitlementService } from '../media/entitlement.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PolicyService } from '../policy/policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueProducer } from '../queues/queue-producer.service';
import { SettingsService } from '../settings/settings.service';
import { PresaleAccessService } from './presale-access.service';
import { supporterBadgesVisible } from '../privacy/preferences';
import { PresaleLedgerService } from './presale-ledger.service';

const DAY_MS = 86_400_000;
const EDITABLE: PresaleStatus[] = ['draft', 'rejected'];
/** Tinglovchiga ko'rinadigan holatlar. */
const PUBLIC: PresaleStatus[] = ['approved', 'live', 'ended'];
/** Albom holatlari: presale faqat hali chiqmagan relizga. */
const ALBUM_OK = ['draft', 'rejected', 'in_review', 'processing', 'scheduled'];

const uzsOf = (minor: bigint) => Number(minor / 100n);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

const PRESALE_INCLUDE = {
  album: {
    select: {
      id: true,
      slug: true,
      title: true,
      type: true,
      status: true,
      releaseAt: true,
      trackCount: true,
      ownerArtistId: true,
      ownerLabelId: true,
      cover: { select: { storageKey: true } },
      releaseTracks: {
        orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
        select: {
          track: { select: { id: true, title: true, durationMs: true, audioAssetId: true } },
        },
      },
    },
  },
  artist: { select: { id: true, name: true, slug: true } },
  label: { select: { id: true, name: true } },
} satisfies Prisma.PresaleInclude;
type PresaleFull = Prisma.PresaleGetPayload<{ include: typeof PRESALE_INCLUDE }>;

/**
 * "Erta tinglash" boshqaruvi: studio (yaratish, tahrir, yuborish, dashboard), leybl tasdig'i, admin moderatsiyasi
 * va tinglovchi sahifasi. To'lov — PresaleCheckoutService, do'konlar — PresaleStoreService, fon — PresaleJobsService.
 */
@Injectable()
export class PresaleService {
  private readonly logger = new Logger(PresaleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly policy: PolicyService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly ledger: PresaleLedgerService,
    private readonly access: PresaleAccessService,
    private readonly providers: ProviderRegistry,
    private readonly entitlements: EntitlementService,
    private readonly notifications: NotificationsService,
    private readonly queue: QueueProducer,
  ) {}

  // ---------------------------------------------------------------- sozlamalar
  async publicConfig(): Promise<PresalePublicConfig> {
    const g = <K extends Parameters<SettingsService['get']>[0]>(k: K) => this.settings.get(k);
    const [
      enabled,
      min,
      max,
      def,
      preview,
      windowMin,
      windowMax,
      commission,
      discount,
      ios,
      play,
      apk,
    ] = await Promise.all([
      g('presale_enabled'),
      g('presale_price_min'),
      g('presale_price_max'),
      g('presale_price_default'),
      g('presale_preview_seconds'),
      g('presale_window_min_days'),
      g('presale_window_max_days'),
      g('presale_commission_percent'),
      g('presale_premium_discount_percent'),
      g('presale_channel_ios'),
      g('presale_channel_android_play'),
      g('presale_channel_android_apk'),
    ]);
    return {
      enabled,
      priceMinUzs: min,
      priceMaxUzs: max,
      priceDefaultUzs: def,
      previewSeconds: preview,
      windowMinDays: windowMin,
      windowMaxDays: windowMax,
      commissionPercent: commission,
      premiumDiscountPercent: discount,
      channels: { ios, android_play: play, android_apk: apk },
    };
  }

  private async assertEnabled(): Promise<void> {
    if (!(await this.settings.get('presale_enabled')))
      throw Errors.forbidden('Erta tinglash yoqilmagan', PRESALE_ERROR_CODES.disabled);
  }

  private coverUrl(p: PresaleFull): string | null {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), p.album.cover?.storageKey);
  }

  private async load(id: string): Promise<PresaleFull> {
    const p = await this.prisma.presale.findUnique({ where: { id }, include: PRESALE_INCLUDE });
    if (!p) throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    return p;
  }

  toStudioView(p: PresaleFull): PresaleStudioView {
    return {
      id: p.id,
      albumId: p.albumId,
      albumTitle: p.album.title,
      artistName: p.artist.name,
      coverUrl: this.coverUrl(p),
      previewTrackId: p.previewTrackId,
      priceUzs: uzsOf(p.priceMinor),
      allowPayMore: p.allowPayMore,
      startsAt: p.startsAt.toISOString(),
      premiereAt: p.premiereAt.toISOString(),
      status: p.status,
      rightsWarrantyAccepted: Boolean(p.rightsWarrantyAcceptedAt),
      labelApproval: p.labelApproval,
      labelName: p.label?.name ?? null,
      rejectionReason: p.status === 'rejected' ? (p.rejectionReason ?? p.labelNote) : null,
      cancelReason: p.cancelReason,
      previewReady: Boolean(p.previewAssetId),
      editable: EDITABLE.includes(p.status),
      submittedAt: iso(p.submittedAt),
      decidedAt: iso(p.decidedAt),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  // ---------------------------------------------------------------- studio
  private async validateTerms(
    priceUzs: number,
    startsAt: Date,
    premiereAt: Date,
    opts: { allowPastStart?: boolean } = {},
  ): Promise<void> {
    const [min, max, minDays, maxDays] = await Promise.all([
      this.settings.get('presale_price_min'),
      this.settings.get('presale_price_max'),
      this.settings.get('presale_window_min_days'),
      this.settings.get('presale_window_max_days'),
    ]);
    if (priceUzs < min || priceUzs > max)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.priceOutOfRange,
        'Narx ruxsat etilgan oraliqdan tashqarida',
        { minUzs: min, maxUzs: max },
      );
    const now = Date.now();
    const window = premiereAt.getTime() - startsAt.getTime();
    if (
      premiereAt.getTime() <= now ||
      (!opts.allowPastStart && startsAt.getTime() < now - 5 * 60_000) ||
      window < Math.max(minDays * DAY_MS, 3_600_000) ||
      window > maxDays * DAY_MS
    ) {
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.windowInvalid,
        "Sotuv va premyera sanalari noto'g'ri",
        { minDays, maxDays },
      );
    }
  }

  /** Reliz egasi artist va (bo'lsa) leybl — leybl relizi yoki faol leybl a'zoligi bo'lsa leybl tasdig'i kerak. */
  private async owners(album: {
    id: string;
    ownerArtistId: string | null;
    ownerLabelId: string | null;
  }): Promise<{ artistId: string; labelId: string | null }> {
    let artistId = album.ownerArtistId;
    if (!artistId) {
      const primary = await this.prisma.albumArtist.findFirst({
        where: { albumId: album.id, role: 'primary' },
        orderBy: { position: 'asc' },
        select: { artistId: true },
      });
      artistId = primary?.artistId ?? null;
    }
    if (!artistId)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.releaseNotEligible,
        "Relizning asosiy artisti yo'q",
      );
    let labelId = album.ownerLabelId;
    if (!labelId) {
      const link = await this.prisma.labelArtist.findFirst({
        where: { artistId, status: 'active' },
        orderBy: { startedAt: 'desc' },
        select: { labelId: true },
      });
      labelId = link?.labelId ?? null;
    }
    return { artistId, labelId };
  }

  async listForArtist(artistId: string): Promise<PresaleStudioView[]> {
    const rows = await this.prisma.presale.findMany({
      where: { artistId },
      include: PRESALE_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => this.toStudioView(r));
  }

  async detail(user: AuthUser, id: string): Promise<PresaleStudioView> {
    const p = await this.load(id);
    await this.policy.assertContent(user, 'album', p.albumId, 'view');
    return this.toStudioView(p);
  }

  async byAlbum(user: AuthUser, albumId: string): Promise<PresaleStudioView | null> {
    await this.policy.assertContent(user, 'album', albumId, 'view');
    const p = await this.prisma.presale.findUnique({
      where: { albumId },
      include: PRESALE_INCLUDE,
    });
    return p ? this.toStudioView(p) : null;
  }

  async create(user: AuthUser, body: PresaleUpsert): Promise<PresaleStudioView> {
    await this.assertEnabled();
    await this.policy.assertContent(user, 'album', body.albumId, 'edit');
    const album = await this.prisma.album.findFirst({
      where: { id: body.albumId, deletedAt: null },
      select: { id: true, status: true, ownerArtistId: true, ownerLabelId: true, releaseAt: true },
    });
    if (!album || !ALBUM_OK.includes(album.status))
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.releaseNotEligible,
        'Bu reliz erta tinglash uchun mos emas',
      );
    if (await this.prisma.presale.count({ where: { albumId: album.id } }))
      throw Errors.conflict(
        PRESALE_ERROR_CODES.exists,
        'Bu reliz uchun erta tinglash allaqachon bor',
      );
    const startsAt = new Date(body.startsAt);
    const premiereAt = new Date(body.premiereAt);
    await this.validateTerms(body.priceUzs, startsAt, premiereAt);
    await this.assertPreviewTrack(album.id, body.previewTrackId ?? null);
    const { artistId, labelId } = await this.owners(album);
    const p = await this.prisma.$transaction(async (tx) => {
      const created = await tx.presale.create({
        data: {
          albumId: album.id,
          artistId,
          labelId,
          createdByUserId: user.id,
          previewTrackId: body.previewTrackId ?? null,
          priceMinor: BigInt(body.priceUzs) * 100n,
          allowPayMore: body.allowPayMore,
          startsAt,
          premiereAt,
          labelApproval: labelId ? 'pending' : 'not_required',
          ...(body.rightsWarrantyAccepted
            ? { rightsWarrantyAcceptedAt: new Date(), rightsWarrantyByUserId: user.id }
            : {}),
        },
      });
      await this.syncReleaseAt(tx, album, premiereAt);
      return created;
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'presale.create',
      entityType: 'presale',
      entityId: p.id,
      meta: { albumId: album.id, priceUzs: body.priceUzs },
    });
    return this.toStudioView(await this.load(p.id));
  }

  /** Albom hali tahrirlanadigan bo'lsa — reliz vaqti premyeraga tenglanadi (go-live shu vaqtda). */
  private async syncReleaseAt(
    tx: Prisma.TransactionClient,
    album: { id: string; status: string; releaseAt: Date | null },
    premiereAt: Date,
  ) {
    if (album.status === 'draft' || album.status === 'rejected')
      await tx.album.update({ where: { id: album.id }, data: { releaseAt: premiereAt } });
    else if (
      !album.releaseAt ||
      Math.abs(album.releaseAt.getTime() - premiereAt.getTime()) > 60_000
    ) {
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.releaseNotEligible,
        "Premyera vaqti reliz vaqtiga teng bo'lishi kerak",
        { releaseAt: iso(album.releaseAt) },
      );
    }
  }

  private async assertPreviewTrack(albumId: string, trackId: string | null) {
    if (!trackId) return;
    const ok = await this.prisma.releaseTrack.count({ where: { albumId, trackId } });
    if (!ok)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.releaseNotEligible,
        'Preview treki shu relizda emas',
      );
  }

  async update(user: AuthUser, id: string, body: PresaleUpdate): Promise<PresaleStudioView> {
    const p = await this.load(id);
    await this.policy.assertContent(user, 'album', p.albumId, 'edit');
    // Tasdiqlangan/jonli presale: faqat premyerani kechiktirish (reliz vaqti ham suriladi). Kechikish
    // `presale_auto_refund_delay_days` dan oshsa — sweep xaridlarni avtomatik qaytaradi.
    if (p.status === 'approved' || p.status === 'live') {
      const keys = Object.keys(body).filter(
        (k) => (body as Record<string, unknown>)[k] !== undefined,
      );
      if (keys.some((k) => k !== 'premiereAt') || !body.premiereAt)
        throw Errors.conflict(
          PRESALE_ERROR_CODES.notEditable,
          'Tasdiqlangan erta tinglashda faqat premyerani kechiktirish mumkin',
        );
      const next = new Date(body.premiereAt);
      if (next <= p.premiereAt)
        throw Errors.badRequest(
          PRESALE_ERROR_CODES.windowInvalid,
          'Premyerani faqat kechiktirish mumkin',
        );
      await this.prisma.$transaction(async (tx) => {
        await tx.presale.update({
          where: { id },
          data: { premiereAt: next, reminder24SentAt: null, reminder1SentAt: null },
        });
        await tx.album.update({ where: { id: p.albumId }, data: { releaseAt: next } });
      });
      await this.audit.log({
        actorUserId: user.id,
        action: 'presale.delay',
        entityType: 'presale',
        entityId: id,
        meta: { from: p.premiereAt.toISOString(), to: next.toISOString() },
      });
      return this.toStudioView(await this.load(id));
    }
    if (!EDITABLE.includes(p.status))
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notEditable,
        "Erta tinglashni hozir o'zgartirib bo'lmaydi",
      );
    const priceUzs = body.priceUzs ?? uzsOf(p.priceMinor);
    const startsAt = body.startsAt ? new Date(body.startsAt) : p.startsAt;
    const premiereAt = body.premiereAt ? new Date(body.premiereAt) : p.premiereAt;
    await this.validateTerms(priceUzs, startsAt, premiereAt);
    if (body.previewTrackId !== undefined)
      await this.assertPreviewTrack(p.albumId, body.previewTrackId);
    await this.prisma.$transaction(async (tx) => {
      await tx.presale.update({
        where: { id },
        data: {
          priceMinor: BigInt(priceUzs) * 100n,
          startsAt,
          premiereAt,
          ...(body.allowPayMore !== undefined ? { allowPayMore: body.allowPayMore } : {}),
          ...(body.previewTrackId !== undefined
            ? { previewTrackId: body.previewTrackId, previewAssetId: null }
            : {}),
          ...(body.rightsWarrantyAccepted === true && !p.rightsWarrantyAcceptedAt
            ? { rightsWarrantyAcceptedAt: new Date(), rightsWarrantyByUserId: user.id }
            : {}),
          ...(body.rightsWarrantyAccepted === false
            ? { rightsWarrantyAcceptedAt: null, rightsWarrantyByUserId: null }
            : {}),
          ...(p.status === 'rejected' ? { status: 'draft' as const } : {}),
        },
      });
      await this.syncReleaseAt(tx, p.album, premiereAt);
    });
    return this.toStudioView(await this.load(id));
  }

  async submit(user: AuthUser, id: string): Promise<PresaleStudioView> {
    await this.assertEnabled();
    const p = await this.load(id);
    await this.policy.assertContent(user, 'album', p.albumId, 'edit');
    if (!EDITABLE.includes(p.status))
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notEditable,
        "Erta tinglashni hozir yuborib bo'lmaydi",
      );
    if (!p.rightsWarrantyAcceptedAt)
      throw Errors.badRequest(PRESALE_ERROR_CODES.rightsRequired, 'Huquqlar kafolatini tasdiqlang');
    await this.validateTerms(uzsOf(p.priceMinor), p.startsAt, p.premiereAt);
    if (!p.album.releaseTracks.some((rt) => rt.track.audioAssetId))
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.releaseNotEligible,
        "Relizda audio yuklangan trek yo'q",
      );
    await this.prisma.presale.update({
      where: { id },
      data: {
        status: 'pending_review',
        submittedAt: new Date(),
        rejectionReason: null,
        ...(p.labelId && p.labelApproval !== 'approved' ? { labelApproval: 'pending' } : {}),
      },
    });
    // Preview (30 s alohida shifrlangan HLS) — moderatsiya bilan parallel tayyorlanadi.
    await this.queue
      .add(JOBS.presalePreview, { presaleId: id })
      .catch((err: Error) =>
        this.logger.warn({ err: err.message, id }, "preview vazifasi qo'yilmadi"),
      );
    await this.audit.log({
      actorUserId: user.id,
      action: 'presale.submit',
      entityType: 'presale',
      entityId: id,
    });
    return this.toStudioView(await this.load(id));
  }

  /** Sotuvlar dashboardi (artist/leybl, `view_revenue`). */
  async dashboard(user: AuthUser, id: string): Promise<PresaleSalesDashboard> {
    const p = await this.load(id);
    await this.policy.assertContent(user, 'album', p.albumId, 'view_revenue');
    return this.dashboardOf(p);
  }

  async dashboardOf(p: Presale): Promise<PresaleSalesDashboard> {
    const [
      totals,
      paid,
      refunded,
      payMore,
      byProvider,
      previewListeners,
      reminders,
      top,
      daily,
      holdDays,
      holdDaysApple,
      holdDaysGoogle,
    ] = await Promise.all([
      this.ledger.totals(p.id),
      this.prisma.presalePurchase.aggregate({
        where: { presaleId: p.id, status: 'paid' },
        _count: true,
        _sum: { amountMinor: true },
      }),
      this.prisma.presalePurchase.count({ where: { presaleId: p.id, status: 'refunded' } }),
      this.prisma.presalePurchase.count({
        where: { presaleId: p.id, status: 'paid', payMoreMinor: { gt: 0 } },
      }),
      this.prisma.presalePurchase.groupBy({
        by: ['provider'],
        where: { presaleId: p.id, status: 'paid' },
        _count: true,
        _sum: { amountMinor: true },
      }),
      this.prisma.presalePreviewView.count({ where: { presaleId: p.id } }),
      this.prisma.presaleReminder.count({ where: { presaleId: p.id } }),
      this.prisma.presalePurchase.findMany({
        where: { presaleId: p.id, status: 'paid' },
        orderBy: [{ amountMinor: 'desc' }, { supporterNumber: 'asc' }],
        take: 10,
        select: {
          supporterNumber: true,
          amountMinor: true,
          user: { select: { displayName: true } },
        },
      }),
      this.prisma.$queryRaw<{ day: string; n: bigint; gross: bigint | null }[]>`
        SELECT to_char(date_trunc('day', paid_at AT TIME ZONE 'Asia/Tashkent'), 'YYYY-MM-DD') AS day, count(*)::bigint AS n, sum(amount_minor)::bigint AS gross
        FROM presale_purchases WHERE presale_id = ${p.id}::uuid AND status = 'paid' AND paid_at IS NOT NULL
        GROUP BY 1 ORDER BY 1`,
      this.ledger.holdDays('local'),
      this.ledger.holdDays('apple'),
      this.ledger.holdDays('google'),
    ]);
    const count = paid._count;
    const anon = (name: string | undefined) =>
      name ? `${[...name.trim()][0]?.toUpperCase() ?? '?'}***` : '***';
    return {
      presaleId: p.id,
      salesCount: count,
      grossUzs: uzsOf(totals.gross),
      commissionUzs: uzsOf(totals.commission),
      storeFeeUzs: uzsOf(totals.storeFee),
      netUzs: uzsOf(totals.net),
      refundedCount: refunded,
      refundedUzs: uzsOf(totals.refunded),
      payMoreCount: payMore,
      payMoreShare: count ? payMore / count : 0,
      avgCheckUzs: count ? uzsOf((paid._sum.amountMinor ?? 0n) / BigInt(count)) : 0,
      previewListeners,
      conversion: previewListeners ? count / previewListeners : null,
      reminderSubscribers: reminders,
      payout: {
        heldUzs: uzsOf(totals.held),
        availableUzs: uzsOf(totals.available),
        paidUzs: uzsOf(totals.paid),
        holdDays,
        holdDaysApple,
        holdDaysGoogle,
        nextReleaseAt: iso(totals.nextReleaseAt),
      },
      byProvider: byProvider.map((b) => ({
        provider: b.provider as PresaleSalesDashboard['byProvider'][number]['provider'],
        count: b._count,
        grossUzs: uzsOf(b._sum.amountMinor ?? 0n),
      })),
      topSupporters: top.map((t) => ({
        supporterNumber: t.supporterNumber!,
        displayName: anon(t.user?.displayName),
        amountUzs: uzsOf(t.amountMinor),
      })),
      daily: daily.map((d) => ({
        date: d.day,
        count: Number(d.n),
        grossUzs: uzsOf(d.gross ?? 0n),
      })),
    };
  }

  // ---------------------------------------------------------------- leybl
  async listForLabel(labelId: string): Promise<PresaleStudioView[]> {
    const rows = await this.prisma.presale.findMany({
      where: { labelId },
      include: PRESALE_INCLUDE,
      orderBy: [{ labelApproval: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows.map((r) => this.toStudioView(r));
  }

  async labelDecide(
    user: AuthUser,
    labelId: string,
    id: string,
    body: PresaleLabelDecision,
  ): Promise<PresaleStudioView> {
    await this.policy.assertLabel(user, labelId, 'manager');
    const p = await this.load(id);
    if (p.labelId !== labelId)
      throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    if (!['draft', 'pending_review', 'rejected'].includes(p.status))
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notEditable,
        'Erta tinglash allaqachon hal qilingan',
      );
    const approve = body.decision === 'approve';
    await this.prisma.presale.update({
      where: { id },
      data: {
        labelApproval: approve ? 'approved' : 'rejected',
        labelDecidedById: user.id,
        labelDecidedAt: new Date(),
        labelNote: body.reason ?? null,
        ...(!approve && p.status === 'pending_review'
          ? {
              status: 'rejected' as const,
              rejectionReason: body.reason ?? null,
              decidedAt: new Date(),
            }
          : {}),
      },
    });
    await this.audit.log({
      actorUserId: user.id,
      action: `presale.label_${body.decision}`,
      entityType: 'presale',
      entityId: id,
      meta: { labelId },
    });
    return this.toStudioView(await this.load(id));
  }

  // ---------------------------------------------------------------- admin
  async adminList(q: {
    status?: PresaleStatus;
    cursor?: string;
    limit: number;
  }): Promise<{ items: PresaleAdminItem[]; nextCursor: string | null }> {
    const rows = await this.prisma.presale.findMany({
      where: q.status ? { status: q.status } : {},
      include: PRESALE_INCLUDE,
      orderBy: [{ submittedAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    const sales = await this.prisma.presalePurchase.groupBy({
      by: ['presaleId'],
      where: { presaleId: { in: page.map((r) => r.id) }, status: 'paid' },
      _count: true,
      _sum: { amountMinor: true },
    });
    return {
      items: page.map((r) => {
        const s = sales.find((x) => x.presaleId === r.id);
        return {
          ...this.toStudioView(r),
          salesCount: s?._count ?? 0,
          grossUzs: uzsOf(s?._sum.amountMinor ?? 0n),
          albumStatus: r.album.status,
        };
      }),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
    };
  }

  async adminDetail(id: string): Promise<PresaleAdminItem & { dashboard: PresaleSalesDashboard }> {
    const p = await this.load(id);
    const dashboard = await this.dashboardOf(p);
    return {
      ...this.toStudioView(p),
      salesCount: dashboard.salesCount,
      grossUzs: dashboard.grossUzs,
      albumStatus: p.album.status,
      dashboard,
    };
  }

  async moderate(
    actor: AuthUser,
    id: string,
    body: PresaleModerationDecision,
  ): Promise<PresaleStudioView> {
    const p = await this.load(id);
    if (p.status !== 'pending_review')
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notEditable,
        "Erta tinglash ko'rib chiqish holatida emas",
      );
    if (body.decision === 'approve' && p.labelId && p.labelApproval !== 'approved')
      throw Errors.conflict(PRESALE_ERROR_CODES.labelApprovalRequired, "Leybl tasdig'i kutilmoqda");
    const approve = body.decision === 'approve';
    await this.prisma.presale.update({
      where: { id },
      data: {
        status: approve ? 'approved' : 'rejected',
        decidedAt: new Date(),
        decidedById: actor.id,
        rejectionReason: approve ? null : (body.reason ?? null),
        ...(approve ? { originalPremiereAt: p.premiereAt } : {}),
      },
    });
    const owners = await this.prisma.artistMember.findMany({
      where: { artistId: p.artistId },
      select: { userId: true },
    });
    for (const o of owners) {
      await this.notifications
        .notify(o.userId, {
          type: 'moderation_result',
          titleKey: approve ? 'notifications.presale.approved' : 'notifications.presale.rejected',
          params: { title: p.album.title, reason: body.reason ?? '' },
          data: { link: `/releases/${p.albumId}`, presaleId: p.id },
          dedupeKey: `presale-decision:${p.id}:${body.decision}:${Date.now()}`,
        })
        .catch(() => undefined);
    }
    return this.toStudioView(await this.load(id));
  }

  // ---------------------------------------------------------------- tinglovchi
  channelFor(platform: PresaleClientPlatform, cfg: PresalePublicConfig): PresalePurchaseChannel {
    if (platform === 'web') return 'local';
    return cfg.channels[platform];
  }

  /** Narxga teng yoki undan qimmat eng arzon do'kon pog'onasi. */
  async storeProductFor(
    channel: PresalePurchaseChannel,
    priceUzs: number,
  ): Promise<{ productId: string; priceUzs: number } | null> {
    if (channel !== 'apple_iap' && channel !== 'google_play') return null;
    const products = await this.settings.get('presale_store_products');
    const list = (channel === 'apple_iap' ? products.ios : products.android)
      .filter((x) => x.priceUzs >= priceUzs)
      .sort((a, b) => a.priceUzs - b.priceUzs);
    return list[0] ?? null;
  }

  async effectivePriceMinor(p: Presale, userId: string | null): Promise<bigint> {
    const discount = await this.settings.get('presale_premium_discount_percent');
    if (!discount || !userId || !(await this.entitlements.isPremium(userId))) return p.priceMinor;
    return ((p.priceMinor * BigInt(100 - discount)) / 100n / 100n) * 100n;
  }

  async publicView(
    id: string,
    userId: string | null,
    platform: PresaleClientPlatform,
  ): Promise<PresalePublicView> {
    const p = await this.load(id);
    if (!PUBLIC.includes(p.status))
      throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    const [cfg, providers, me, multiplier] = await Promise.all([
      this.publicConfig(),
      this.providers.enabled(),
      userId ? this.meOf(p, userId) : null,
      this.settings.get('presale_pay_more_max_multiplier'),
    ]);
    const price = await this.effectivePriceMinor(p, userId);
    const channel = this.channelFor(platform, cfg);
    const product = await this.storeProductFor(channel, uzsOf(price));
    const previewTrack =
      p.album.releaseTracks.find((rt) => rt.track.id === p.previewTrackId)?.track ??
      p.album.releaseTracks[0]?.track ??
      null;
    return {
      id: p.id,
      status: p.status,
      album: {
        id: p.album.id,
        slug: p.album.slug,
        title: p.album.title,
        type: p.album.type,
        coverUrl: this.coverUrl(p),
        trackCount: p.album.trackCount,
      },
      artist: { id: p.artist.id, name: p.artist.name, slug: p.artist.slug },
      previewTrack: previewTrack
        ? { id: previewTrack.id, title: previewTrack.title, durationMs: previewTrack.durationMs }
        : null,
      priceUzs: uzsOf(p.priceMinor),
      effectivePriceUzs: uzsOf(price),
      allowPayMore: p.allowPayMore,
      payMoreMultipliers: [...PRESALE_PAY_MORE_MULTIPLIERS],
      payMoreMaxUzs: p.allowPayMore ? uzsOf(price) * (multiplier - 1) : 0,
      startsAt: p.startsAt.toISOString(),
      premiereAt: p.premiereAt.toISOString(),
      previewSeconds: cfg.previewSeconds,
      supportersCount: await this.prisma.presalePurchase.count({
        where: { presaleId: p.id, status: 'paid' },
      }),
      me,
      purchase: {
        channel,
        providers: channel === 'local' ? providers : [],
        storeProductId: product?.productId ?? null,
      },
    };
  }

  private async meOf(
    p: PresaleFull,
    userId: string,
  ): Promise<NonNullable<PresalePublicView['me']>> {
    const [purchase, reminded, isOwner] = await Promise.all([
      this.prisma.presalePurchase.findFirst({
        where: { presaleId: p.id, userId, status: 'paid' },
        select: { supporterNumber: true },
      }),
      this.prisma.presaleReminder.count({ where: { presaleId: p.id, userId } }),
      this.access.isTeam(userId, [p.artistId], p.labelId ? [p.labelId] : []),
    ]);
    return {
      purchased: Boolean(purchase),
      supporterNumber: purchase?.supporterNumber ?? null,
      reminded: reminded > 0,
      isOwner,
    };
  }

  /**
   * Relizning treklari (tinglash navbati uchun). Premyeradan oldin faqat xaridor, artist/leybl jamoasi yoki Premium
   * erta kirish oynasidagi foydalanuvchiga; boshqalarga 403. Audio URL qaytarilmaydi — ijro `tracks/:id/stream`
   * (o'sha kirish qoidasi, shifrlangan HLS + kalit tokeni) orqali.
   */
  async tracksFor(id: string, userId: string | null): Promise<TrackSummary[]> {
    const p = await this.load(id);
    if (!PUBLIC.includes(p.status) && p.status !== 'pending_review')
      throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    const released = p.premiereAt <= new Date() && p.album.status === 'published';
    if (!released) {
      const ok =
        userId !== null &&
        ((await this.access.hasPurchase(userId, p.id)) ||
          (await this.access.isTeam(userId, [p.artistId], p.labelId ? [p.labelId] : [])) ||
          ((await this.entitlements.isPremium(userId)) &&
            (await this.earlyAccessOpen(p.album.id))));
      if (!ok) throw new AppException(403, 'FORBIDDEN', 'Premyeragacha faqat xaridorlar tinglaydi');
    }
    const rows = await this.prisma.releaseTrack.findMany({
      where: { albumId: p.album.id, track: { deletedAt: null } },
      orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
      select: {
        track: {
          select: {
            id: true,
            title: true,
            version: true,
            durationMs: true,
            explicit: true,
            isAi: true,
            playCount: true,
            cover: { select: { storageKey: true } },
            artists: {
              orderBy: { position: 'asc' },
              select: {
                artist: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    verifiedAt: true,
                    isAi: true,
                    avatar: { select: { storageKey: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const cdn = this.config.get('CDN_PUBLIC_URL');
    const albumCover = this.coverUrl(p);
    return rows.map(({ track: t }) => ({
      id: t.id,
      title: t.version ? `${t.title} (${t.version})` : t.title,
      durationSec: Math.round(t.durationMs / 1000),
      explicit: t.explicit,
      ai: t.isAi || t.artists.some((x) => x.artist.isAi),
      coverUrl: publicMediaUrl(cdn, t.cover?.storageKey) ?? albumCover,
      artists: t.artists.map(({ artist: a }) => ({
        id: a.id,
        name: a.name,
        slug: a.slug ?? a.id,
        avatarUrl: publicMediaUrl(cdn, a.avatar?.storageKey),
        verified: Boolean(a.verifiedAt),
        ai: a.isAi,
      })),
      album: { id: p.album.id, title: p.album.title },
      playCount: Number(t.playCount),
    }));
  }

  private async earlyAccessOpen(albumId: string): Promise<boolean> {
    return (
      (await this.prisma.track.count({
        where: { releaseTracks: { some: { albumId } }, earlyAccessAt: { lte: new Date() } },
      })) > 0
    );
  }

  /** Bosh sahifa "Premyeralar": jonli va tasdiqlangan (yaqinlashayotgan) presale'lar. */
  async premieres(limit = 12): Promise<PresaleCard[]> {
    if (!(await this.settings.get('presale_enabled'))) return [];
    const rows = await this.prisma.presale.findMany({
      where: { status: { in: ['live', 'approved'] }, premiereAt: { gt: new Date() } },
      include: PRESALE_INCLUDE,
      orderBy: [{ status: 'desc' }, { premiereAt: 'asc' }],
      take: limit,
    });
    const counts = await this.prisma.presalePurchase.groupBy({
      by: ['presaleId'],
      where: { presaleId: { in: rows.map((r) => r.id) }, status: 'paid' },
      _count: true,
    });
    return rows.map((r) => ({
      id: r.id,
      albumId: r.albumId,
      albumSlug: r.album.slug,
      title: r.album.title,
      artistName: r.artist.name,
      artistId: r.artistId,
      coverUrl: this.coverUrl(r),
      priceUzs: uzsOf(r.priceMinor),
      status: r.status,
      startsAt: r.startsAt.toISOString(),
      premiereAt: r.premiereAt.toISOString(),
      supportersCount: counts.find((c) => c.presaleId === r.id)?._count ?? 0,
    }));
  }

  /** Albom bo'yicha presale (web reliz sahifasi). */
  async idForAlbum(albumId: string): Promise<{ id: string } | null> {
    const p = await this.prisma.presale.findFirst({
      where: { albumId, status: { in: PUBLIC } },
      select: { id: true },
    });
    return p;
  }

  async remind(userId: string, id: string, on: boolean): Promise<{ reminded: boolean }> {
    const p = await this.prisma.presale.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!p || !PUBLIC.includes(p.status))
      throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    if (on)
      await this.prisma.presaleReminder.upsert({
        where: { presaleId_userId: { presaleId: id, userId } },
        create: { presaleId: id, userId },
        update: {},
      });
    else await this.prisma.presaleReminder.deleteMany({ where: { presaleId: id, userId } });
    return { reminded: on };
  }

  /** Foydalanuvchining qo'llab-quvvatlovchi nishonlari (profil, trek sahifasi). */
  async badges(
    userId: string,
    opts: { albumId?: string; trackId?: string } = {},
  ): Promise<SupporterBadge[]> {
    const rows = await this.prisma.presalePurchase.findMany({
      where: {
        userId,
        status: 'paid',
        ...(opts.albumId ? { presale: { albumId: opts.albumId } } : {}),
        ...(opts.trackId
          ? { presale: { album: { releaseTracks: { some: { trackId: opts.trackId } } } } }
          : {}),
      },
      orderBy: { paidAt: 'desc' },
      take: 100,
      select: {
        presaleId: true,
        supporterNumber: true,
        paidAt: true,
        presale: {
          select: {
            albumId: true,
            album: { select: { title: true } },
            artist: { select: { name: true } },
          },
        },
      },
    });
    return rows.map((r) => ({
      presaleId: r.presaleId,
      albumId: r.presale.albumId,
      albumTitle: r.presale.album.title,
      artistName: r.presale.artist.name,
      supporterNumber: r.supporterNumber!,
      purchasedAt: (r.paidAt ?? new Date()).toISOString(),
    }));
  }

  /**
   * Ommaviy profil: foydalanuvchi nishonlari. Foydalanuvchi sozlamalarda yashirgan bo'lsa
   * (`preferences.showSupporterBadges = false`) — bo'sh ro'yxat (mavjudligi ham oshkor qilinmaydi).
   */
  async publicBadges(userId: string): Promise<SupporterBadge[]> {
    const u = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, status: 'active' },
      select: { id: true, preferences: true },
    });
    if (!u) throw new AppException(404, 'NOT_FOUND', 'Topilmadi');
    if (!supporterBadgesVisible(u.preferences)) return [];
    return this.badges(u.id);
  }
}
