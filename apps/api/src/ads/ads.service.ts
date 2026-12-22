import { Inject, Injectable } from '@nestjs/common';
import type { AdPlacement } from '@prisma/client';
import type { AdClientPlacement, AdNextResult } from '@zornavo/shared';
import type Redis from 'ioredis';
import { randomBytes } from 'node:crypto';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { AppConfig } from '../config/app-config.service';
import { EntitlementService } from '../media/entitlement.service';
import { uuidv7 } from '../plays/uuidv7';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import {
  adClickDedupeKey,
  adDailyCapKey,
  adImpressionDedupeKey,
  adServedKey,
  adTotalCapKey,
  adTracksSinceKey,
  adUserCapKey,
  AD_COUNTER_TTL_SEC,
} from './ad-keys';
import { matchesTargeting, pickWeighted } from './ad-targeting';

export const PLACEMENT_MAP: Record<AdClientPlacement, AdPlacement[]> = {
  banner: ['home_banner', 'sidebar_banner'],
  audio_skip: ['on_skip', 'between_tracks'],
  player_cover: ['player_cover'],
};
const AUDIO_PLACEMENTS: AdPlacement[] = ['on_skip', 'between_tracks'];
const SERVED_TTL_SEC = 3600;

interface Served {
  userId: string;
  impressionId: string;
  creativeId: string;
  campaignId: string;
  placement: AdPlacement;
  clickUrl: string | null;
}

export interface AdClientCtx {
  country: string | null;
  deviceInstallId: string | null;
}

const day = (d = new Date()) => d.toISOString().slice(0, 10);
const frequencyCap = (v: unknown): number | null => {
  const n = v && typeof v === 'object' ? (v as Record<string, unknown>).perUserPerDay : null;
  return typeof n === 'number' && n > 0 ? n : null;
};

/**
 * Bepul foydalanuvchilarga reklama berish. Premium (va "hamma bepul" rejimi) — reklama yo'q; `ads_enabled=false` — yo'q.
 * Audio reklama `ad_frequency_tracks` trekdan keyin (hisoblagich pleyerda). Kampaniya: faol, muddatida,
 * kreativ tasdiqlangan, auditoriya mos, cheklovlar (jami/kunlik/foydalanuvchiga kunlik) oshmagan.
 * Ko'rsatish/bosish bir martalik token bilan, Redis'da dedupe (qayta yuborish ikki marta yozilmaydi).
 */
@Injectable()
export class AdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async next(userId: string, placement: AdClientPlacement, ctx: AdClientCtx): Promise<AdNextResult> {
    if (await this.entitlements.isPremium(userId)) return { ad: null, reason: 'premium' };
    if (!(await this.settings.get('ads_enabled'))) return { ad: null, reason: 'ads_disabled' };
    if (placement === 'audio_skip') {
      const since = Number((await this.redis.get(adTracksSinceKey(userId))) ?? 0);
      if (since < (await this.settings.get('ad_frequency_tracks'))) return { ad: null, reason: 'frequency' };
    }
    const now = new Date();
    const [user, device] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true, city: true, countryCode: true, gender: true, birthDate: true } }),
      ctx.deviceInstallId ? this.prisma.device.findUnique({ where: { userId_installId: { userId, installId: ctx.deviceInstallId } }, select: { id: true, platform: true } }) : null,
    ]);
    if (!user) throw Errors.unauthorized();
    const creatives = await this.prisma.adCreative.findMany({
      where: {
        status: 'approved',
        deletedAt: null,
        placements: { hasSome: PLACEMENT_MAP[placement] },
        OR: [{ locale: null }, { locale: user.locale }],
        campaign: {
          status: 'active',
          deletedAt: null,
          AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
      },
      include: {
        asset: { select: { storageKey: true } },
        campaign: { select: { id: true, targeting: true, priority: true, frequencyCap: true, dailyImpressionCap: true, totalImpressionCap: true } },
      },
      take: 200,
    });
    const audience = {
      locale: user.locale,
      city: user.city,
      region: null,
      country: ctx.country ?? user.countryCode,
      platform: device?.platform ?? null,
      gender: user.gender,
      birthDate: user.birthDate,
    };
    const eligible: (typeof creatives[number] & { priority: number })[] = [];
    for (const c of creatives) {
      if (!matchesTargeting(c.campaign.targeting, audience, now)) continue;
      const cap = frequencyCap(c.campaign.frequencyCap);
      const [userN, dayN, totalN] = await this.redis.mget(
        adUserCapKey(c.campaignId, userId, day(now)),
        adDailyCapKey(c.campaignId, day(now)),
        adTotalCapKey(c.campaignId),
      );
      if (cap !== null && Number(userN ?? 0) >= cap) continue;
      if (c.campaign.dailyImpressionCap && Number(dayN ?? 0) >= c.campaign.dailyImpressionCap) continue;
      if (c.campaign.totalImpressionCap && Number(totalN ?? 0) >= c.campaign.totalImpressionCap) continue;
      eligible.push({ ...c, priority: c.campaign.priority });
    }
    const chosen = pickWeighted(eligible);
    if (!chosen) return { ad: null, reason: 'no_fill' };
    const servedPlacement = PLACEMENT_MAP[placement].find((p) => chosen.placements.includes(p))!;
    const token = randomBytes(18).toString('base64url');
    const served: Served = {
      userId,
      impressionId: uuidv7(),
      creativeId: chosen.id,
      campaignId: chosen.campaignId,
      placement: servedPlacement,
      clickUrl: chosen.clickUrl,
    };
    await this.redis.set(adServedKey(token), JSON.stringify(served), 'EX', SERVED_TTL_SEC);
    return {
      ad: {
        token,
        creativeId: chosen.id,
        campaignId: chosen.campaignId,
        format: chosen.format,
        placement: servedPlacement,
        title: chosen.title,
        body: chosen.body,
        clickUrl: chosen.clickUrl,
        mediaUrl: publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), chosen.asset?.storageKey),
        durationMs: chosen.durationMs,
        skippableAfterMs: chosen.skippableAfterMs,
      },
      reason: null,
    };
  }

  private async served(userId: string, token: string): Promise<Served> {
    const raw = await this.redis.get(adServedKey(token));
    const s = raw ? (JSON.parse(raw) as Served) : null;
    if (!s || s.userId !== userId) throw Errors.notFound('Reklama topilmadi yoki muddati o\'tgan', 'AD_TOKEN_INVALID');
    return s;
  }

  async impression(userId: string, input: { token: string; viewedMs?: number; completed: boolean; skipped: boolean }, ctx: AdClientCtx) {
    const s = await this.served(userId, input.token);
    const first = await this.redis.set(adImpressionDedupeKey(input.token), '1', 'EX', AD_COUNTER_TTL_SEC, 'NX');
    if (!first) return { recorded: false };
    const device = ctx.deviceInstallId
      ? await this.prisma.device.findUnique({ where: { userId_installId: { userId, installId: ctx.deviceInstallId } }, select: { id: true, platform: true } })
      : null;
    const now = new Date();
    await this.prisma.adImpression.create({
      data: {
        id: s.impressionId,
        occurredAt: now,
        creativeId: s.creativeId,
        campaignId: s.campaignId,
        userId,
        deviceId: device?.id ?? null,
        placement: s.placement,
        platform: device?.platform ?? null,
        countryCode: ctx.country,
        viewedMs: input.viewedMs ?? null,
        completed: input.completed,
        skipped: input.skipped,
      },
    });
    const d = day(now);
    const m = this.redis
      .multi()
      .incr(adUserCapKey(s.campaignId, userId, d))
      .expire(adUserCapKey(s.campaignId, userId, d), 2 * 86_400)
      .incr(adDailyCapKey(s.campaignId, d))
      .expire(adDailyCapKey(s.campaignId, d), 2 * 86_400)
      .incr(adTotalCapKey(s.campaignId));
    if (AUDIO_PLACEMENTS.includes(s.placement)) m.set(adTracksSinceKey(userId), '0', 'EX', AD_COUNTER_TTL_SEC);
    await m.exec();
    return { recorded: true };
  }

  async click(userId: string, token: string) {
    const s = await this.served(userId, token);
    const first = await this.redis.set(adClickDedupeKey(token), '1', 'EX', AD_COUNTER_TTL_SEC, 'NX');
    if (first) {
      await this.prisma.adClick.create({
        data: { occurredAt: new Date(), impressionId: s.impressionId, creativeId: s.creativeId, campaignId: s.campaignId, userId },
      });
    }
    return { recorded: Boolean(first), clickUrl: s.clickUrl };
  }
}
