import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { dateMonth, earliestRaiseMonth } from './platform-share-rules';
import { PlatformShareService } from './platform-share.service';
import { addMonths } from './royalty-calc';

const BATCH = 500;
const percent = (bps: number) => String(bps / 100);
interface Change {
  id: string;
  at: Date;
  month: string;
  from: number;
  to: number;
  /** Undan oldingi oydagi ulush: `to` bilan teng bo'lsa — rejalashtirilgan o'zgarish bekor qilingan. */
  before: number;
}

/**
 * Platforma ulushi o'zgarganda sherikka (artist/leybl egalari) xabar. Worker har 5 daqiqada chaqiradi: `notified_at`
 * bo'sh yozuvlar. Xabar turi `system` — foydalanuvchi o'chira olmaydi (shartnoma bo'yicha majburiy xabar).
 * Takroriy urinish xavfsiz: `dedupeKey` bir xil bo'lsa ikkinchi bildirishnoma yaratilmaydi.
 */
@Injectable()
export class PlatformShareNoticeService {
  private readonly logger = new Logger(PlatformShareNoticeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly shares: PlatformShareService,
  ) {}

  async sendPending(): Promise<{ changes: number; notified: number }> {
    let changes = 0;
    let notified = 0;
    const custom = await this.prisma.platformShareRate.findMany({
      where: { notifiedAt: null },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    for (const r of custom) {
      const month = dateMonth(r.validFrom);
      const to = r.shareBps ?? (await this.shares.standard(month));
      const holder = r.artistId ? { artistId: r.artistId } : { labelId: r.labelId! };
      if (r.prevBps !== null && r.prevBps !== to) {
        const prevMonth = addMonths(month, -1);
        const before =
          (await this.shares.effective(prevMonth)).find(
            (h) => h.holderType === r.holderType && h.holderId === (r.artistId ?? r.labelId),
          )?.shareBps ?? (await this.shares.standard(prevMonth));
        const change = { id: r.id, at: r.updatedAt, month, from: r.prevBps, to, before };
        await this.warnIfLate(change);
        notified += await this.tell(holder, change);
      }
      // `updatedAt` — shu orada yana o'zgartirilgan bo'lsa, yangi qiymat keyingi safar yuboriladi.
      await this.prisma.platformShareRate.updateMany({
        where: { id: r.id, updatedAt: r.updatedAt },
        data: { notifiedAt: new Date(), updatedAt: r.updatedAt },
      });
      changes += 1;
    }
    const standards = await this.prisma.platformShareStandard.findMany({
      where: { notifiedAt: null },
      orderBy: { validFrom: 'asc' },
    });
    for (const s of standards) {
      const month = dateMonth(s.validFrom);
      if (s.prevBps !== null && s.prevBps !== s.shareBps) {
        const own = await this.shares.effective(month);
        const change = {
          id: s.id,
          at: s.updatedAt,
          month,
          from: s.prevBps,
          to: s.shareBps,
          before: await this.shares.standard(addMonths(month, -1)),
        };
        await this.warnIfLate(change);
        const except = (t: 'artist' | 'label') =>
          own.filter((h) => h.holderType === t).map((h) => h.holderId);
        const [artists, labels] = await Promise.all([
          this.prisma.artist.findMany({
            where: { deletedAt: null, members: { some: {} }, id: { notIn: except('artist') } },
            select: { id: true },
          }),
          this.prisma.label.findMany({
            where: { deletedAt: null, members: { some: {} }, id: { notIn: except('label') } },
            select: { id: true },
          }),
        ]);
        for (const a of artists) notified += await this.tell({ artistId: a.id }, change);
        for (const l of labels) notified += await this.tell({ labelId: l.id }, change);
      }
      await this.prisma.platformShareStandard.updateMany({
        where: { id: s.id, updatedAt: s.updatedAt },
        data: { notifiedAt: new Date(), updatedAt: s.updatedAt },
      });
      changes += 1;
    }
    if (changes) this.logger.log({ changes, notified }, "Platforma ulushi o'zgarishi xabarlari");
    return { changes, notified };
  }

  /** Worker uzoq to'xtab qolib, oshirish xabari muddatidan kech ketayotgan bo'lsa — xato sifatida qayd etiladi (kuzatuv signali). */
  private async warnIfLate(c: Change): Promise<void> {
    if (c.to <= c.before) return;
    // E'londan keyin yuborishga bir kun zaxira: oy boshi kechasi bir necha daqiqalik kechikish xato emas.
    const late = Date.now() - c.at.getTime() > 86_400_000;
    if (late && c.month < earliestRaiseMonth(new Date(), await this.shares.noticeDays()))
      this.logger.error(
        { id: c.id, month: c.month, announcedAt: c.at },
        'Platforma ulushi oshishi haqidagi xabar muddatidan kech yuborilmoqda',
      );
  }

  /** Egalarga (owner; egasi bo'lmasa — barcha a'zolarga). Qaytaradi: nechta odamga yuborildi. */
  private async tell(
    holder: { artistId: string } | { labelId: string },
    c: Change,
  ): Promise<number> {
    const artist = 'artistId' in holder;
    const members = artist
      ? await this.prisma.artistMember.findMany({
          where: { artistId: holder.artistId },
          select: { userId: true, role: true, artist: { select: { name: true } } },
        })
      : await this.prisma.labelMember.findMany({
          where: { labelId: holder.labelId },
          select: { userId: true, role: true, label: { select: { name: true } } },
        });
    const owners = members.filter((m) => m.role === 'owner');
    const list = owners.length ? owners : members;
    const holderId = artist ? holder.artistId : holder.labelId;
    const [y, m] = c.month.split('-');
    for (const u of list)
      await this.notifications.notify(u.userId, {
        type: 'system',
        titleKey:
          c.to === c.before
            ? 'notifications.platform_share_cancelled'
            : 'notifications.platform_share_changed',
        params: {
          holder: 'artist' in u ? u.artist.name : u.label.name,
          date: `01.${m}.${y}`,
          // Bekor qilinganda — e'lon qilingan foiz; aks holda shu sanagacha haqiqatan amal qiladigan foiz.
          from: percent(c.to === c.before ? c.from : c.before),
          to: percent(c.to),
        },
        data: { route: '/revenue', studio: artist ? 'artist' : 'label' },
        dedupeKey: `platform-share:${c.id}:${c.at.getTime()}:${holderId}:${u.userId}`,
      });
    return list.length;
  }
}
