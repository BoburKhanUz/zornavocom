import { Inject, Injectable } from '@nestjs/common';
import type { AdFormat, AdPlacement } from '@prisma/client';
import type { AdClientPlacement, AdEventInput, AdEventResult, AdNextResult } from '@zornavo/shared';
import type Redis from 'ioredis';
import { randomBytes } from 'node:crypto';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { AppConfig } from '../config/app-config.service';
import { EntitlementService } from '../media/entitlement.service';
import { MediaService } from '../media/media.service';
import { uuidv7 } from '../plays/uuidv7';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import {
  adClickDedupeKey,
  adDailyCapKey,
  adEventDedupeKey,
  adVideoPlaysSinceKey,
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
/** Skip hodisasi uchun tarmoq kechikishi zaxirasi (ms): impression va skip so'rovlari orasidagi server vaqti. */
const SKIP_TOLERANCE_MS = 2000;

interface Served {
  userId: string;
  impressionId: string;
  creativeId: string;
  campaignId: string;
  placement: AdPlacement;
  clickUrl: string | null;
  /** Video pre-roll: shu vaqtdan oldin skip qabul qilinmaydi. */
  skippableAfterMs?: number | null;
}

interface PickOptions {
  /** Faqat shu formatdagi kreativlar (video pre-roll — `video`). */
  format?: AdFormat;
  /** Video kreativ: mediaUrl — worker tayyorlagan HLS master (imzolangan); tayyor bo'lmagani berilmaydi. */
  hls?: boolean;
  /** Platforma chegarasi (ms): kreativ kichikroq qiymat bera oladi, kattaroq emas. */
  maxSkippableAfterMs?: number;
}

/** `media_assets.metadata.hlsMaster` (worker `processVideo` yozadi). */
const hlsMasterOf = (metadata: unknown): string | null => {
  const m =
    metadata && typeof metadata === 'object'
      ? (metadata as Record<string, unknown>).hlsMaster
      : null;
  return typeof m === 'string' && m ? m : null;
};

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
    private readonly media: MediaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async next(
    userId: string,
    placement: AdClientPlacement,
    ctx: AdClientCtx,
  ): Promise<AdNextResult> {
    if (await this.entitlements.isPremium(userId)) return { ad: null, reason: 'premium' };
    if (!(await this.settings.get('ads_enabled'))) return { ad: null, reason: 'ads_disabled' };
    if (placement === 'audio_skip') {
      const since = Number((await this.redis.get(adTracksSinceKey(userId))) ?? 0);
      if (since < (await this.settings.get('ad_frequency_tracks')))
        return { ad: null, reason: 'frequency' };
    }
    return this.pick(userId, PLACEMENT_MAP[placement], ctx);
  }

  /**
   * Klip oldidan pre-roll (W34). Har HLS klip ijrosi hisoblagichni oshiradi; `video_ad_every_n_views` ga yetganda
   * reklama navbati keladi va reklama HAQIQATAN ko'rsatilguncha (impression) navbatda qoladi. Premium,
   * `all_free_mode`, `ads_enabled=false` yoki `video_ad_every_n_views=0` — reklama yo'q (hisoblagich ham oshmaydi).
   */
  async videoPreroll(userId: string, ctx: AdClientCtx): Promise<AdNextResult> {
    if (await this.entitlements.isPremium(userId)) return { ad: null, reason: 'premium' };
    if (!(await this.settings.get('ads_enabled'))) return { ad: null, reason: 'ads_disabled' };
    const every = await this.settings.get('video_ad_every_n_views');
    if (every <= 0) return { ad: null, reason: 'ads_disabled' };
    const key = adVideoPlaysSinceKey(userId);
    const [[, n]] = (await this.redis.multi().incr(key).expire(key, AD_COUNTER_TTL_SEC).exec()) as [
      [unknown, number],
    ];
    if (Number(n) < every) return { ad: null, reason: 'frequency' };
    const maxSkip = (await this.settings.get('video_ad_skippable_after_sec')) * 1000;
    return this.pick(userId, ['video_preroll'], ctx, {
      format: 'video',
      hls: true,
      maxSkippableAfterMs: maxSkip,
    });
  }

  private async pick(
    userId: string,
    placements: AdPlacement[],
    ctx: AdClientCtx,
    opts: PickOptions = {},
  ): Promise<AdNextResult> {
    const now = new Date();
    const [user, device] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { locale: true, city: true, countryCode: true, gender: true, birthDate: true },
      }),
      ctx.deviceInstallId
        ? this.prisma.device.findUnique({
            where: { userId_installId: { userId, installId: ctx.deviceInstallId } },
            select: { id: true, platform: true },
          })
        : null,
    ]);
    if (!user) throw Errors.unauthorized();
    const creatives = await this.prisma.adCreative.findMany({
      where: {
        status: 'approved',
        deletedAt: null,
        placements: { hasSome: placements },
        ...(opts.format ? { format: opts.format } : {}),
        ...(opts.hls ? { asset: { status: 'ready', deletedAt: null } } : {}),
        OR: [{ locale: null }, { locale: user.locale }],
        campaign: {
          status: 'active',
          deletedAt: null,
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
      },
      include: {
        asset: { select: { storageKey: true, metadata: true, durationMs: true } },
        campaign: {
          select: {
            id: true,
            targeting: true,
            priority: true,
            frequencyCap: true,
            dailyImpressionCap: true,
            totalImpressionCap: true,
          },
        },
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
    const eligible: ((typeof creatives)[number] & { priority: number })[] = [];
    for (const c of creatives) {
      if (opts.hls && !hlsMasterOf(c.asset?.metadata)) continue;
      if (!matchesTargeting(c.campaign.targeting, audience, now)) continue;
      const cap = frequencyCap(c.campaign.frequencyCap);
      const [userN, dayN, totalN] = await this.redis.mget(
        adUserCapKey(c.campaignId, userId, day(now)),
        adDailyCapKey(c.campaignId, day(now)),
        adTotalCapKey(c.campaignId),
      );
      if (cap !== null && Number(userN ?? 0) >= cap) continue;
      if (c.campaign.dailyImpressionCap && Number(dayN ?? 0) >= c.campaign.dailyImpressionCap)
        continue;
      if (c.campaign.totalImpressionCap && Number(totalN ?? 0) >= c.campaign.totalImpressionCap)
        continue;
      eligible.push({ ...c, priority: c.campaign.priority });
    }
    const chosen = pickWeighted(eligible);
    if (!chosen) return { ad: null, reason: 'no_fill' };
    const servedPlacement = placements.find((p) => chosen.placements.includes(p))!;
    const token = randomBytes(18).toString('base64url');
    const skippableAfterMs =
      opts.maxSkippableAfterMs !== undefined
        ? Math.min(chosen.skippableAfterMs ?? opts.maxSkippableAfterMs, opts.maxSkippableAfterMs)
        : chosen.skippableAfterMs;
    const master = opts.hls ? hlsMasterOf(chosen.asset?.metadata) : null;
    const mediaUrl = master
      ? this.media.signCdnUrl(master, SERVED_TTL_SEC)
      : publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), chosen.asset?.storageKey);
    const served: Served = {
      userId,
      impressionId: uuidv7(),
      creativeId: chosen.id,
      campaignId: chosen.campaignId,
      placement: servedPlacement,
      clickUrl: chosen.clickUrl,
      skippableAfterMs,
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
        mediaUrl,
        durationMs: chosen.durationMs ?? chosen.asset?.durationMs ?? null,
        skippableAfterMs,
      },
      reason: null,
    };
  }

  private async served(userId: string, token: string): Promise<Served> {
    const raw = await this.redis.get(adServedKey(token));
    const s = raw ? (JSON.parse(raw) as Served) : null;
    if (!s || s.userId !== userId)
      throw Errors.notFound("Reklama topilmadi yoki muddati o'tgan", 'AD_TOKEN_INVALID');
    return s;
  }

  async impression(
    userId: string,
    input: { token: string; viewedMs?: number; completed: boolean; skipped: boolean },
    ctx: AdClientCtx,
  ) {
    const s = await this.served(userId, input.token);
    const now = new Date();
    // Qiymat — ko'rsatish vaqti: `ad_impressions` (id, occurred_at) kaliti; yakun/skip hodisasi shu qatorni yangilaydi.
    const first = await this.redis.set(
      adImpressionDedupeKey(input.token),
      now.toISOString(),
      'EX',
      AD_COUNTER_TTL_SEC,
      'NX',
    );
    if (!first) return { recorded: false };
    const device = ctx.deviceInstallId
      ? await this.prisma.device.findUnique({
          where: { userId_installId: { userId, installId: ctx.deviceInstallId } },
          select: { id: true, platform: true },
        })
      : null;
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
    if (AUDIO_PLACEMENTS.includes(s.placement))
      m.set(adTracksSinceKey(userId), '0', 'EX', AD_COUNTER_TTL_SEC);
    if (s.placement === 'video_preroll')
      m.set(adVideoPlaysSinceKey(userId), '0', 'EX', AD_COUNTER_TTL_SEC);
    await m.exec();
    return { recorded: true };
  }

  /**
   * Yakun / o'tkazib yuborish (W34): faqat ko'rsatish yozilgandan keyin, token bo'yicha bir marta. Skip — kreativ
   * ruxsat bergan vaqtdan oldin (server soati bo'yicha, tarmoq zaxirasi bilan) qabul qilinmaydi.
   */
  async event(userId: string, input: AdEventInput): Promise<AdEventResult> {
    const s = await this.served(userId, input.token);
    const at = await this.redis.get(adImpressionDedupeKey(input.token));
    const startedAt = at ? new Date(at) : null;
    if (!startedAt || Number.isNaN(startedAt.getTime()))
      throw Errors.conflict('AD_NOT_STARTED', 'Reklama hali boshlanmagan');
    if (input.event === 'skip') {
      const allowed = s.skippableAfterMs ?? null;
      if (allowed === null || Date.now() - startedAt.getTime() + SKIP_TOLERANCE_MS < allowed) {
        throw Errors.conflict('AD_NOT_SKIPPABLE', "Reklamani hozircha o'tkazib yuborib bo'lmaydi");
      }
    }
    const first = await this.redis.set(
      adEventDedupeKey(input.token),
      input.event,
      'EX',
      AD_COUNTER_TTL_SEC,
      'NX',
    );
    if (!first) return { recorded: false };
    const r = await this.prisma.adImpression.updateMany({
      where: { id: s.impressionId, occurredAt: startedAt },
      data: {
        completed: input.event === 'complete',
        skipped: input.event === 'skip',
        ...(input.viewedMs !== undefined ? { viewedMs: input.viewedMs } : {}),
      },
    });
    if (!r.count) {
      await this.redis.del(adEventDedupeKey(input.token));
      throw Errors.conflict('AD_NOT_STARTED', 'Reklama hali boshlanmagan');
    }
    return { recorded: true };
  }

  async click(userId: string, token: string) {
    const s = await this.served(userId, token);
    const first = await this.redis.set(
      adClickDedupeKey(token),
      '1',
      'EX',
      AD_COUNTER_TTL_SEC,
      'NX',
    );
    if (first) {
      await this.prisma.adClick.create({
        data: {
          occurredAt: new Date(),
          impressionId: s.impressionId,
          creativeId: s.creativeId,
          campaignId: s.campaignId,
          userId,
        },
      });
    }
    return { recorded: Boolean(first), clickUrl: s.clickUrl };
  }
}
