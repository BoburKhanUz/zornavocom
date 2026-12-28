import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PlatformShareCurrent, PlatformShareView } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { HolderShare, HolderType } from './royalty-calc';
import { nextMonth, tashkentMonth } from './royalty-rules';

const dateOf = (month: string) => new Date(`${month}T00:00:00Z`);
const monthStr = (d: Date) => d.toISOString().slice(0, 7);

/**
 * Artist/leybl bilan kelishilgan platforma ulushi. Standart — `platform_share_bps` sozlamasi.
 * O'zgarish oydan kuchga kiradi: odatda keyingi oydan; joriy oydan — faqat ulush kamaysa (egasi foydasiga).
 * O'tgan oylarga ta'sir qilmaydi. Leybl relizida leybl ulushi ishlaydi (tinglash egasi — leybl).
 */
@Injectable()
export class PlatformShareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Berilgan oyda ('YYYY-MM-01') amal qiladigan alohida ulushlar (standartga qaytganlar kirmaydi). */
  async effective(month: string): Promise<HolderShare[]> {
    const rows = await this.prisma.platformShareRate.findMany({
      where: { validFrom: { lte: dateOf(month) } },
      orderBy: { validFrom: 'desc' },
      select: { holderType: true, artistId: true, labelId: true, shareBps: true },
    });
    const seen = new Map<string, HolderShare | null>();
    for (const r of rows) {
      const holderId = (r.artistId ?? r.labelId)!;
      const key = `${r.holderType}:${holderId}`;
      if (seen.has(key)) continue;
      seen.set(
        key,
        r.shareBps === null ? null : { holderType: r.holderType, holderId, shareBps: r.shareBps },
      );
    }
    return [...seen.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .flatMap(([, v]) => (v ? [v] : []));
  }

  /** Admin ro'yxatlari uchun: standart va hozir amaldagi alohida ulushlar. */
  async current(): Promise<PlatformShareCurrent> {
    return {
      standardBps: await this.settings.get('platform_share_bps'),
      holders: await this.effective(tashkentMonth(new Date())),
    };
  }

  async view(holderType: HolderType, holderId: string): Promise<PlatformShareView> {
    await this.assertHolder(holderType, holderId);
    const now = tashkentMonth(new Date());
    const [standardBps, rows] = await Promise.all([
      this.settings.get('platform_share_bps'),
      this.prisma.platformShareRate.findMany({
        where: this.where(holderType, holderId),
        orderBy: { validFrom: 'desc' },
        take: 100,
      }),
    ]);
    const active = rows.find((r) => r.validFrom <= dateOf(now));
    return {
      standardBps,
      currentBps: active?.shareBps ?? standardBps,
      custom: active?.shareBps != null,
      currentMonth: now.slice(0, 7),
      nextMonth: nextMonth(now).slice(0, 7),
      history: rows.map((r) => ({
        id: r.id,
        month: monthStr(r.validFrom),
        shareBps: r.shareBps,
        note: r.note,
        createdAt: r.updatedAt.toISOString(),
      })),
    };
  }

  async set(
    b: {
      holderType: HolderType;
      holderId: string;
      shareBps: number | null;
      month: string;
      note?: string;
    },
    actorId: string,
  ): Promise<PlatformShareView> {
    const before = await this.view(b.holderType, b.holderId);
    const target = b.shareBps ?? before.standardBps;
    if (b.month < before.currentMonth)
      throw Errors.badRequest('PLATFORM_SHARE_PAST', "O'tgan oy ulushini o'zgartirib bo'lmaydi");
    if (b.month === before.currentMonth) {
      if (target > before.currentBps)
        throw Errors.badRequest(
          'PLATFORM_SHARE_RAISE_CURRENT',
          'Platforma ulushi faqat keyingi oydan oshiriladi',
        );
      const locked = await this.prisma.royaltyPeriod.count({
        where: {
          periodStart: dateOf(`${b.month}-01`),
          status: { notIn: ['open', 'calculated'] },
        },
      });
      if (locked) throw Errors.conflict('PERIOD_LOCKED', 'Davr tasdiqlangan yoki yopilgan');
    }
    const validFrom = dateOf(`${b.month}-01`);
    const holder = this.where(b.holderType, b.holderId);
    const data = { shareBps: b.shareBps, note: b.note || null, createdById: actorId };
    const prev = before.history.find((h) => h.month === b.month);
    try {
      if (prev) await this.prisma.platformShareRate.update({ where: { id: prev.id }, data });
      else await this.prisma.platformShareRate.create({ data: { ...holder, ...data, validFrom } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw Errors.conflict('CONFLICT', "Ulush hozirgina boshqa xodim tomonidan o'zgartirildi");
      throw e;
    }
    await this.audit.recordChange({
      entityType: b.holderType,
      entityId: b.holderId,
      diff: {
        platformShareBps: { from: prev ? prev.shareBps : before.currentBps, to: b.shareBps },
        platformShareFrom: { from: null, to: b.month },
      },
      actorUserId: actorId,
      source: 'admin',
    });
    return this.view(b.holderType, b.holderId);
  }

  private where(holderType: HolderType, holderId: string) {
    return holderType === 'artist'
      ? { holderType, artistId: holderId }
      : { holderType, labelId: holderId };
  }

  private async assertHolder(holderType: HolderType, id: string) {
    const n =
      holderType === 'artist'
        ? await this.prisma.artist.count({ where: { id, deletedAt: null } })
        : await this.prisma.label.count({ where: { id, deletedAt: null } });
    if (!n) throw Errors.notFound(holderType === 'artist' ? 'Artist topilmadi' : 'Leybl topilmadi');
  }
}
