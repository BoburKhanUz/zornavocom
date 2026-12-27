import { Injectable, Logger } from '@nestjs/common';
import type { Presale } from '@prisma/client';
import { JOBS, PRESALE_ERROR_CODES } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueProducer } from '../queues/queue-producer.service';
import { SettingsService } from '../settings/settings.service';
import { PresaleRefundService, type PresaleRefundOutcome } from './presale-refund.service';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface SweepResult {
  wentLive: number;
  ended: number;
  reminded24: number;
  reminded1: number;
  cancelledDelayed: number;
  refundsQueued: number;
}

/**
 * Presale fon jarayonlari (worker `presale` navbati, har 5 daqiqa / kunlik):
 * - `approved` → `live` (sotuv boshlandi va albom moderatsiyadan o'tgan — `scheduled`);
 * - premyera keldi → `ended` (albomni `scheduled → published` qilishni mavjud `goLive` bajaradi);
 * - premyeradan −24 soat va −1 soat oldin xaridorlar va "eslatish" obunachilariga bildirishnoma (dedupe);
 * - premyera `presale_auto_refund_delay_days` dan ko'proq kechiksa — presale bekor, xaridlar avtomatik qaytariladi;
 * - bekor qilingan presale va dublikat to'lovlar uchun qaytarish vazifalari;
 * - kunlik dayjest: artist jamoasiga oxirgi sutkadagi sotuvlar.
 * Barcha bosqichlar idempotent (holat/vaqt belgilari bilan).
 */
@Injectable()
export class PresaleJobsService {
  private readonly logger = new Logger(PresaleJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly queue: QueueProducer,
    private readonly refunds: PresaleRefundService,
    private readonly audit: AuditService,
  ) {}

  async sweep(now = new Date(), limit = 500): Promise<SweepResult> {
    const r: SweepResult = {
      wentLive: 0,
      ended: 0,
      reminded24: 0,
      reminded1: 0,
      cancelledDelayed: 0,
      refundsQueued: 0,
    };
    const enabled = await this.settings.get('presale_enabled');

    // 1) Sotuv boshlanishi: albom moderatsiyadan o'tgan bo'lishi kerak (aks holda presale `approved` da kutadi).
    if (enabled) {
      const toLive = await this.prisma.presale.findMany({
        where: {
          status: 'approved',
          startsAt: { lte: now },
          premiereAt: { gt: now },
          album: { status: 'scheduled', deletedAt: null },
        },
        select: { id: true, previewAssetId: true },
        take: limit,
      });
      for (const p of toLive) {
        const n = await this.prisma.presale.updateMany({
          where: { id: p.id, status: 'approved' },
          data: { status: 'live', liveAt: now },
        });
        r.wentLive += n.count;
        if (!p.previewAssetId)
          await this.queue.add(JOBS.presalePreview, { presaleId: p.id }).catch(() => undefined);
      }
    }

    // 2) Premyeradan keyin: tugadi.
    const ended = await this.prisma.presale.updateMany({
      where: { status: { in: ['approved', 'live'] }, premiereAt: { lte: now } },
      data: { status: 'ended', endedAt: now },
    });
    r.ended = ended.count;

    // 3) Kechikkan premyera → avtomatik bekor + qaytarish.
    const delayDays = await this.settings.get('presale_auto_refund_delay_days');
    const delayed = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM presales
      WHERE status IN ('approved', 'live') AND original_premiere_at IS NOT NULL
        AND premiere_at - original_premiere_at > make_interval(days => ${delayDays}::int)
      LIMIT ${limit}`;
    for (const d of delayed) {
      await this.cancelInternal(d.id, 'premiere_delayed', null);
      r.cancelledDelayed++;
    }

    // 4) Eslatmalar (−24 soat, −1 soat).
    if (enabled) {
      r.reminded24 = await this.remind(now, 24, limit);
      r.reminded1 = await this.remind(now, 1, limit);
    }

    // 5) Qaytarish navbati: bekor qilingan presale xaridlari va dublikat to'lovlar (refund_state = requested).
    const toRefund = await this.prisma.presalePurchase.findMany({
      where: {
        OR: [
          { status: 'paid', refundState: 'none', presale: { status: 'cancelled' } },
          { status: 'canceled', refundState: 'requested', paidAt: { not: null } },
        ],
      },
      select: { id: true, refundReason: true, presale: { select: { cancelReason: true } } },
      take: limit,
    });
    for (const p of toRefund) {
      await this.queue.add(JOBS.presaleRefund, {
        purchaseId: p.id,
        reason: (p.refundReason ?? p.presale.cancelReason ?? 'presale_cancelled').slice(0, 200),
      });
      r.refundsQueued++;
    }
    if (Object.values(r).some(Boolean)) this.logger.log(r, 'presale sweep');
    return r;
  }

  private async remind(now: Date, hours: 24 | 1, limit: number): Promise<number> {
    const field = hours === 24 ? 'reminder24SentAt' : 'reminder1SentAt';
    const due = await this.prisma.presale.findMany({
      where: {
        status: { in: ['approved', 'live'] },
        premiereAt: { gt: now, lte: new Date(now.getTime() + hours * HOUR) },
        [field]: null,
        // −24 soat eslatmasi premyeraga 1 soatdan kam qolganda yuborilmaydi (−1 soat yetarli).
        ...(hours === 24 ? { NOT: { premiereAt: { lte: new Date(now.getTime() + HOUR) } } } : {}),
      },
      select: {
        id: true,
        albumId: true,
        premiereAt: true,
        album: { select: { title: true } },
        artist: { select: { name: true } },
      },
      take: limit,
    });
    let sent = 0;
    for (const p of due) {
      const claimed = await this.prisma.presale.updateMany({
        where: { id: p.id, [field]: null },
        data: { [field]: now },
      });
      if (!claimed.count) continue;
      const [buyers, subs] = await Promise.all([
        this.prisma.presalePurchase.findMany({
          where: { presaleId: p.id, status: 'paid' },
          select: { userId: true },
        }),
        this.prisma.presaleReminder.findMany({
          where: { presaleId: p.id },
          select: { userId: true },
        }),
      ]);
      const buyerIds = new Set(buyers.map((b) => b.userId).filter((x): x is string => Boolean(x)));
      const all = new Set([...buyerIds, ...subs.map((s) => s.userId)]);
      for (const userId of all) {
        const buyer = buyerIds.has(userId);
        await this.notifications
          .notify(userId, {
            type: 'new_release',
            titleKey: `notifications.presale.premiere_${hours === 24 ? '24h' : '1h'}${buyer ? '_buyer' : ''}`,
            params: { title: p.album.title, artist: p.artist.name },
            data: { link: `/presale/${p.id}`, presaleId: p.id, albumId: p.albumId },
            dedupeKey: `presale-premiere:${p.id}:${hours}:${userId}`,
          })
          .catch((err: Error) => this.logger.warn({ err: err.message }, 'eslatma yuborilmadi'));
        sent++;
      }
    }
    return sent;
  }

  /** Kunlik dayjest: oxirgi dayjestdan beri sotuv bo'lgan presale'lar uchun artist jamoasiga. */
  async digest(now = new Date()): Promise<number> {
    const rows = await this.prisma.presale.findMany({
      where: {
        status: { in: ['live', 'ended'] },
        OR: [{ endedAt: null }, { endedAt: { gt: new Date(now.getTime() - 2 * DAY) } }],
      },
      select: {
        id: true,
        artistId: true,
        lastDigestAt: true,
        liveAt: true,
        albumId: true,
        album: { select: { title: true } },
      },
    });
    let sent = 0;
    for (const p of rows) {
      const since = p.lastDigestAt ?? p.liveAt ?? new Date(now.getTime() - DAY);
      const [period, total] = await Promise.all([
        this.prisma.presalePurchase.aggregate({
          where: { presaleId: p.id, status: 'paid', paidAt: { gt: since, lte: now } },
          _count: true,
          _sum: { amountMinor: true },
        }),
        this.prisma.presalePurchase.count({ where: { presaleId: p.id, status: 'paid' } }),
      ]);
      await this.prisma.presale.update({ where: { id: p.id }, data: { lastDigestAt: now } });
      if (!period._count) continue;
      const members = await this.prisma.artistMember.findMany({
        where: { artistId: p.artistId },
        select: { userId: true },
      });
      for (const m of members) {
        await this.notifications
          .notify(m.userId, {
            type: 'system',
            titleKey: 'notifications.presale.digest',
            params: {
              title: p.album.title,
              count: period._count,
              total,
              amount: Number((period._sum.amountMinor ?? 0n) / 100n),
            },
            data: { link: `/releases/${p.albumId}`, presaleId: p.id },
            dedupeKey: `presale-digest:${p.id}:${now.toISOString().slice(0, 10)}:${m.userId}`,
          })
          .catch(() => undefined);
        sent++;
      }
    }
    return sent;
  }

  async refundOne(purchaseId: string, reason: string): Promise<PresaleRefundOutcome> {
    return this.refunds.refund(purchaseId, reason, { userId: null });
  }

  /** Admin (yoki artist — hali sotuv boshlanmagan bo'lsa): presale'ni bekor qilish, xaridlar qaytariladi. */
  async cancel(
    actor: AuthUser,
    id: string,
    reason: string,
    opts: { asArtist?: boolean } = {},
  ): Promise<Presale> {
    const p = await this.prisma.presale.findUnique({ where: { id } });
    if (!p) throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    if (p.status === 'cancelled' || p.status === 'ended')
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notEditable,
        "Erta tinglashni bekor qilib bo'lmaydi",
      );
    if (opts.asArtist && p.status === 'live')
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notEditable,
        "Sotuv boshlangan — bekor qilish uchun qo'llab-quvvatlash xizmatiga yozing",
      );
    return this.cancelInternal(id, reason, actor.id);
  }

  private async cancelInternal(
    id: string,
    reason: string,
    actorId: string | null,
  ): Promise<Presale> {
    const updated = await this.prisma.presale.update({
      where: { id },
      data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason.slice(0, 1000) },
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'presale.cancel',
      entityType: 'presale',
      entityId: id,
      meta: { reason },
    });
    const paid = await this.prisma.presalePurchase.findMany({
      where: { presaleId: id, status: 'paid', refundState: 'none' },
      select: { id: true },
    });
    for (const p of paid)
      await this.queue
        .add(JOBS.presaleRefund, {
          purchaseId: p.id,
          reason: `presale_cancelled: ${reason}`.slice(0, 200),
        })
        .catch(() => undefined);
    return updated;
  }
}
