import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { dateMonth } from './platform-share-rules';
import { PlatformShareService } from './platform-share.service';

const BATCH = 500;
const percent = (bps: number) => String(bps / 100);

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
      if (r.prevBps !== null && r.prevBps !== to)
        notified += await this.tell(holder, {
          id: r.id,
          at: r.updatedAt,
          month,
          from: r.prevBps,
          to,
        });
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
        const change = { id: s.id, at: s.updatedAt, month, from: s.prevBps, to: s.shareBps };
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

  /** Egalarga (owner; egasi bo'lmasa — barcha a'zolarga). Qaytaradi: nechta odamga yuborildi. */
  private async tell(
    holder: { artistId: string } | { labelId: string },
    c: { id: string; at: Date; month: string; from: number; to: number },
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
        titleKey: 'notifications.platform_share_changed',
        params: {
          holder: 'artist' in u ? u.artist.name : u.label.name,
          date: `01.${m}.${y}`,
          from: percent(c.from),
          to: percent(c.to),
        },
        data: { route: '/revenue', studio: artist ? 'artist' : 'label' },
        dedupeKey: `platform-share:${c.id}:${c.at.getTime()}:${holderId}:${u.userId}`,
      });
    return list.length;
  }
}
