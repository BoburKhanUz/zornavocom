import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PlatformShareCurrent, PlatformShareView, StudioPlatformShare } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { HolderShare, HolderType } from './royalty-calc';
import {
  dateMonth,
  earliestRaiseMonth,
  lockShares,
  monthDate,
  monthLocked,
  rateAt,
  type SharePoint,
} from './platform-share-rules';
import { nextMonth, tashkentMonth } from './royalty-rules';

interface CustomPoint {
  month: string;
  /** null — standart ulush. */
  shareBps: number | null;
}
const toPoints = (rows: { validFrom: Date; shareBps: number | null }[]): CustomPoint[] =>
  rows.map((r) => ({ month: dateMonth(r.validFrom), shareBps: r.shareBps }));

/** Egasining istalgan oydagi ulushi: alohida kelishuv, bo'lmasa — shu oydagi standart. */
export const rateOf =
  (custom: readonly CustomPoint[], standards: readonly SharePoint[], fallbackBps: number) =>
  (month: string): number => {
    let own: number | null = null;
    for (const p of custom) if (p.month <= month) own = p.shareBps;
    return own ?? rateAt(standards, month) ?? fallbackBps;
  };

/**
 * Artist/leybl bilan kelishilgan platforma ulushi. Standart — `platform_share_bps` sozlamasi (oylik tarixi bilan).
 * Kamayish joriy oydan ham bo'ladi; oshish — faqat `platform_share_notice_days` (kamida 30 kun) oldin e'lon qilinib,
 * undan keyin boshlanadigan oydan, ungacha eski ulush saqlanadi. O'tgan oylarga ta'sir qilmaydi. Leybl relizida leybl ulushi ishlaydi (tinglash egasi — leybl).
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
      where: { validFrom: { lte: monthDate(month) } },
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

  /** Standart ulush tarixi (oy bo'yicha o'sish tartibida). Bo'sh — sozlama hech o'zgarmagan. */
  private async standards(db: Prisma.TransactionClient = this.prisma): Promise<SharePoint[]> {
    const rows = await db.platformShareStandard.findMany({ orderBy: { validFrom: 'asc' } });
    return rows.map((r) => ({ month: dateMonth(r.validFrom), shareBps: r.shareBps }));
  }

  /** Berilgan oyda ('YYYY-MM-01') amal qiladigan standart ulush. Sozlama o'zgarsa ham o'tgan oylar o'zgarmaydi. */
  async standard(month: string): Promise<number> {
    return rateAt(await this.standards(), month) ?? this.settings.get('platform_share_bps');
  }

  /** Oshirishdan necha kun oldin xabar beriladi. */
  noticeDays(): Promise<number> {
    return this.settings.get('platform_share_notice_days');
  }

  /** Admin ro'yxatlari uchun: hozir amaldagi standart va alohida ulushlar. */
  async current(): Promise<PlatformShareCurrent> {
    const month = tashkentMonth(new Date());
    return { standardBps: await this.standard(month), holders: await this.effective(month) };
  }

  /** Kabinet uchun: hozirgi ulush va oldindan e'lon qilingan o'zgarishlar (standart va alohida birga). */
  async schedule(holderType: HolderType, holderId: string): Promise<StudioPlatformShare> {
    const now = tashkentMonth(new Date());
    const [rows, standards, fallback] = await Promise.all([
      this.prisma.platformShareRate.findMany({
        where: this.where(holderType, holderId),
        orderBy: { validFrom: 'asc' },
      }),
      this.standards(),
      this.settings.get('platform_share_bps'),
    ]);
    const at = rateOf(toPoints(rows), standards, fallback);
    const months = [...rows.map((r) => dateMonth(r.validFrom)), ...standards.map((p) => p.month)];
    const currentBps = at(now);
    let last = currentBps;
    const upcoming = [...new Set(months.filter((m) => m > now))].sort().flatMap((m) => {
      const shareBps = at(m);
      if (shareBps === last) return [];
      last = shareBps;
      return [{ month: m.slice(0, 7), shareBps }];
    });
    return { currentBps, upcoming };
  }

  async view(holderType: HolderType, holderId: string): Promise<PlatformShareView> {
    await this.assertHolder(holderType, holderId);
    const at = new Date();
    const now = tashkentMonth(at);
    const [standards, fallback, noticeDays, rows] = await Promise.all([
      this.standards(),
      this.settings.get('platform_share_bps'),
      this.settings.get('platform_share_notice_days'),
      this.prisma.platformShareRate.findMany({
        where: this.where(holderType, holderId),
        orderBy: { validFrom: 'desc' },
        take: 100,
      }),
    ]);
    const standardBps = rateAt(standards, now) ?? fallback;
    const active = rows.find((r) => r.validFrom <= monthDate(now));
    return {
      standardBps,
      currentBps: active?.shareBps ?? standardBps,
      custom: active?.shareBps != null,
      currentMonth: now.slice(0, 7),
      nextMonth: nextMonth(now).slice(0, 7),
      earliestRaiseMonth: earliestRaiseMonth(at, noticeDays).slice(0, 7),
      noticeDays,
      standardUpcoming: standards
        .filter((p) => p.month > now)
        .map((p) => ({ month: p.month.slice(0, 7), shareBps: p.shareBps })),
      history: rows.map((r) => ({
        id: r.id,
        month: dateMonth(r.validFrom).slice(0, 7),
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
    await this.assertHolder(b.holderType, b.holderId);
    const at = new Date();
    const now = tashkentMonth(at);
    const month = `${b.month}-01`;
    if (month < now)
      throw Errors.badRequest('PLATFORM_SHARE_PAST', "O'tgan oy ulushini o'zgartirib bo'lmaydi");
    const noticeDays = await this.settings.get('platform_share_notice_days');
    const fallback = await this.settings.get('platform_share_bps');
    const earliest = earliestRaiseMonth(at, noticeDays);
    const holder = this.where(b.holderType, b.holderId);
    const before = await this.prisma.$transaction(async (tx) => {
      await lockShares(tx);
      const rows = await tx.platformShareRate.findMany({
        where: holder,
        orderBy: { validFrom: 'asc' },
      });
      const standards = await this.standards(tx);
      const old = toPoints(rows);
      const next = [...old.filter((p) => p.month !== month), { month, shareBps: b.shareBps }].sort(
        (x, y) => (x.month < y.month ? -1 : 1),
      );
      const was = rateOf(old, standards, fallback);
      const will = rateOf(next, standards, fallback);
      // Xabar muddati tugaguncha hech bir oyda ulush avval belgilanganidan oshmaydi.
      for (let m = month; m < earliest; m = nextMonth(m))
        if (will(m) > was(m))
          throw Errors.badRequest(
            'PLATFORM_SHARE_NOTICE',
            `Platforma ulushi eng erta ${earliest.slice(0, 7)} oyidan oshiriladi (kamida ${noticeDays} kun oldin xabar beriladi)`,
            { days: noticeDays, earliestMonth: earliest.slice(0, 7) },
          );
      if (month === now && (await monthLocked(tx, now)))
        throw Errors.conflict('PERIOD_LOCKED', 'Davr tasdiqlangan yoki yopilgan');
      const prev = rows.find((r) => dateMonth(r.validFrom) === month);
      const data = {
        shareBps: b.shareBps,
        note: b.note || null,
        createdById: actorId,
        // Xabari hali yuborilmagan yozuv tuzatilsa — sherik ko'rgan oxirgi qiymat saqlanadi.
        prevBps: prev && !prev.notifiedAt ? prev.prevBps : was(month),
        notifiedAt: null,
      };
      if (prev) await tx.platformShareRate.update({ where: { id: prev.id }, data });
      else
        await tx.platformShareRate.create({
          data: { ...holder, ...data, validFrom: monthDate(month) },
        });
      return prev ? prev.shareBps : was(month);
    });
    await this.audit.recordChange({
      entityType: b.holderType,
      entityId: b.holderId,
      diff: {
        platformShareBps: { from: before, to: b.shareBps },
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
