import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DevicePlatform, Prisma } from '@prisma/client';
import type { HistoryItem, PlayBatch, PlayEventInput, PlayIngestResult } from '@zornavo/shared';
import { CatalogService, TRACK_INCLUDE, visibleTrack } from '../catalog/catalog.service';
import type { RequestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { decodeCursor, encodeCursor } from '../library/cursor';
import { EntitlementService } from '../media/entitlement.service';
import { PrismaService } from '../prisma/prisma.service';
import { privateIntervals } from '../privacy/preferences';
import { SettingsService } from '../settings/settings.service';
import {
  exceedsTrackDuration,
  isBotUserAgent,
  overlapsTooMuch,
  type FraudRule,
} from './fraud-signals';
import { isPlayTimestampAccepted, PLAY_MAX_AGE_MS } from './play-window';
import { uuidv7 } from './uuidv7';

export interface PlayContext extends RequestMeta {
  /** Ishonchli proksi (Cloudflare) bergan mamlakat kodi. */
  countryCode: string | null;
}

interface Normalized {
  index: number;
  input: PlayEventInput;
  clientEventId: string;
  occurredAt: Date;
  listenedMs: number;
}

/** "Yaqinda tinglangan"da ko'rsatiladigan minimal tinglash. */
const HISTORY_MIN_MS = 5_000;
/** Tarix oynasi (partitsiyalar 13 oy saqlanadi; ro'yxat uchun 90 kun yetarli). */
const HISTORY_WINDOW_MS = 90 * 24 * 3600_000;

/**
 * Tinglash hodisalarini qabul qilish (`play_events`):
 * - idempotent: `clientEventId` (UNIQUE (client_event_id, occurred_at)) — qayta yuborish dublikat yaratmaydi;
 * - qabul oynasi `play-window.ts` (−14 kun … +5 daqiqa), oynadan tashqari hodisa alohida rad etiladi (butun paket emas);
 * - `counted` = tinglangan ≥ `min_play_seconds` va firibgarlik signali yo'q;
 * - huquq egasi, asosiy artist va reliz — tinglash paytidagi snapshot;
 * - qurilma (`X-Device-Id`), IP, mamlakat (Cloudflare), sessiya, Premium holati yoziladi.
 */
@Injectable()
export class PlaysService {
  private readonly logger = new Logger(PlaysService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementService,
    private readonly catalog: CatalogService,
  ) {}

  async ingest(user: AuthUser, body: PlayBatch, ctx: PlayContext): Promise<PlayIngestResult> {
    const inputs: PlayEventInput[] = 'events' in body ? body.events : [body];
    const now = new Date();
    const rejected: PlayIngestResult['rejected'] = [];
    const normalized: Normalized[] = [];
    inputs.forEach((input, index) => {
      const listenedMs = input.durationListenedMs ?? (input.listenedSec ?? 0) * 1000;
      const occurredAt = input.occurredAt
        ? new Date(input.occurredAt)
        : new Date(now.getTime() - listenedMs);
      if (!isPlayTimestampAccepted(occurredAt, now)) {
        rejected.push({
          index,
          clientEventId: input.clientEventId ?? null,
          code: 'PLAY_TIMESTAMP_OUT_OF_RANGE',
        });
        return;
      }
      normalized.push({
        index,
        input,
        clientEventId: input.clientEventId ?? randomUUID(),
        occurredAt,
        listenedMs,
      });
    });

    // Paket ichidagi va bazadagi dublikatlar.
    const ids = [...new Set(normalized.map((n) => n.clientEventId))];
    const existing = ids.length
      ? await this.prisma.playEvent.findMany({
          where: {
            clientEventId: { in: ids },
            occurredAt: { gte: new Date(now.getTime() - PLAY_MAX_AGE_MS - 3600_000) },
          },
          select: { clientEventId: true, occurredAt: true },
        })
      : [];
    const seen = new Set(existing.map((e) => `${e.clientEventId}|${e.occurredAt.getTime()}`));
    let duplicates = 0;
    const fresh: Normalized[] = [];
    for (const n of normalized) {
      const key = `${n.clientEventId}|${n.occurredAt.getTime()}`;
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      fresh.push(n);
    }

    // Treklar va snapshot.
    const trackIds = [...new Set(fresh.map((n) => n.input.trackId))];
    const tracks = trackIds.length
      ? await this.prisma.track.findMany({
          where: {
            id: { in: trackIds },
            deletedAt: null,
            status: { in: ['published', 'taken_down'] },
          },
          select: {
            id: true,
            durationMs: true,
            rightsHolderType: true,
            ownerArtistId: true,
            ownerLabelId: true,
            artists: { orderBy: { position: 'asc' }, take: 1, select: { artistId: true } },
            releaseTracks: {
              where: { album: { status: 'published', deletedAt: null } },
              orderBy: [{ album: { releaseDate: 'asc' } }, { albumId: 'asc' }],
              take: 1,
              select: { albumId: true },
            },
          },
        })
      : [];
    const byId = new Map(tracks.map((t) => [t.id, t]));

    const [minPlaySec, maxRepeats, premium, device] = await Promise.all([
      this.settings.get('min_play_seconds'),
      this.settings.get('play_fraud_max_repeats_per_hour'),
      this.entitlements.isPremium(user.id),
      ctx.deviceInstallId
        ? this.prisma.device.findUnique({
            where: { userId_installId: { userId: user.id, installId: ctx.deviceInstallId } },
            select: { id: true, platform: true, blockedAt: true },
          })
        : null,
    ]);
    const bot = isBotUserAgent(ctx.userAgent);

    // rapid_repeat / overlap uchun oxirgi hisoblangan tinglashlar (paketdagi eng erta vaqt − 1 soat dan).
    const earliest = fresh.reduce((m, n) => Math.min(m, n.occurredAt.getTime()), now.getTime());
    const recent = fresh.length
      ? await this.prisma.playEvent.findMany({
          where: {
            userId: user.id,
            counted: true,
            occurredAt: {
              gte: new Date(earliest - 3600_000),
              lte: new Date(now.getTime() + 3600_000),
            },
          },
          select: { trackId: true, occurredAt: true, durationListenedMs: true },
        })
      : [];
    const counted: { trackId: string; at: number; end: number }[] = recent.map((r) => ({
      trackId: r.trackId,
      at: r.occurredAt.getTime(),
      end: r.occurredAt.getTime() + r.durationListenedMs,
    }));

    const rows: Prisma.PlayEventCreateManyInput[] = [];
    const flags: { id: string; occurredAt: Date; rule: FraudRule; trackId: string }[] = [];
    let countedNow = 0;
    for (const n of fresh.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
      const t = byId.get(n.input.trackId);
      if (!t) {
        rejected.push({
          index: n.index,
          clientEventId: n.input.clientEventId ?? null,
          code: 'TRACK_NOT_FOUND',
        });
        continue;
      }
      const listened = t.durationMs > 0 ? Math.min(n.listenedMs, t.durationMs * 2) : n.listenedMs;
      let isCounted = listened >= minPlaySec * 1000;
      let reason: string | null = isCounted ? null : 'too_short';
      let rule: FraudRule | null = null;
      if (bot) rule = 'bot_ua';
      else if (device?.blockedAt) rule = 'device_blocked';
      else if (exceedsTrackDuration(n.listenedMs, t.durationMs)) rule = 'duration_exceeds_track';
      else if (isCounted) {
        const at = n.occurredAt.getTime();
        const repeats = counted.filter(
          (c) => c.trackId === t.id && c.at > at - 3600_000 && c.at <= at,
        ).length;
        if (repeats >= maxRepeats) rule = 'rapid_repeat';
        else if (
          overlapsTooMuch(
            { start: at, end: at + listened },
            counted.map((c) => ({ start: c.at, end: c.end })),
          )
        )
          rule = 'overlap';
      }
      if (rule) {
        isCounted = false;
        reason = rule === 'rapid_repeat' ? 'rate_limited' : 'fraud';
      }
      const id = uuidv7(n.occurredAt.getTime());
      if (isCounted) {
        counted.push({
          trackId: t.id,
          at: n.occurredAt.getTime(),
          end: n.occurredAt.getTime() + listened,
        });
        countedNow++;
      }
      if (rule) flags.push({ id, occurredAt: n.occurredAt, rule, trackId: t.id });
      rows.push({
        id,
        occurredAt: n.occurredAt,
        clientEventId: n.clientEventId,
        receivedAt: now,
        userId: user.id,
        trackId: t.id,
        albumId:
          n.input.contextType === 'album' && n.input.contextId
            ? n.input.contextId
            : (t.releaseTracks[0]?.albumId ?? null),
        artistId: t.artists[0]?.artistId ?? null,
        rightsHolderType: t.rightsHolderType,
        rightsHolderId: (t.rightsHolderType === 'label' ? t.ownerLabelId : t.ownerArtistId)!,
        sessionId: user.sessionId,
        deviceId: device?.id ?? null,
        platform: (n.input.platform ?? device?.platform ?? null) as DevicePlatform | null,
        appVersion: n.input.appVersion ?? null,
        source: n.input.source,
        contextType: n.input.contextType ?? null,
        contextId: n.input.contextId ?? null,
        durationListenedMs: listened,
        trackDurationMs: t.durationMs,
        counted: isCounted,
        notCountedReason: reason,
        skipped: n.input.skipped,
        quality: n.input.quality ?? null,
        isOffline: n.input.isOffline,
        isPremium: premium,
        ip: ctx.ip,
        countryCode: ctx.countryCode,
        fraudFlagged: Boolean(rule),
      });
    }

    if (rows.length) {
      const res = await this.prisma.playEvent.createMany({ data: rows, skipDuplicates: true });
      duplicates += rows.length - res.count;
      // Faqat haqiqatan yozilgan hisoblangan hodisalar treklar hisoblagichiga qo'shiladi.
      const inserted = await this.prisma.playEvent.findMany({
        where: {
          id: { in: rows.map((r) => r.id!) },
          occurredAt: { gte: new Date(earliest), lte: new Date(now.getTime() + 3600_000) },
        },
        select: { id: true, trackId: true, counted: true },
      });
      const mine = inserted;
      const perTrack = new Map<string, number>();
      for (const r of mine)
        if (r.counted) perTrack.set(r.trackId, (perTrack.get(r.trackId) ?? 0) + 1);
      if (perTrack.size) {
        // Bitta so'rov (avval har trek uchun alohida UPDATE + updated_at). Tartib (id) — parallel paketlar orasida
        // qulf tartibi bir xil bo'lsin (deadlock yo'q). updated_at o'zgartirilmaydi: tinglash kontent tahriri emas.
        const entries = [...perTrack.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        await this.prisma.$executeRaw`
          UPDATE tracks t SET play_count = t.play_count + v.n
          FROM (SELECT unnest(${entries.map(([id]) => id)}::uuid[]) AS id, unnest(${entries.map(([, n]) => n)}::int[]) AS n ORDER BY 1) v
          WHERE t.id = v.id`;
      }
      const insertedIds = new Set(mine.map((r) => r.id));
      const realFlags = flags.filter((f) => insertedIds.has(f.id));
      if (realFlags.length) {
        await this.prisma.fraudFlag.createMany({
          data: realFlags.map((f) => ({
            targetType: 'play_event' as const,
            targetId: f.id,
            targetOccurredAt: f.occurredAt,
            ip: ctx.ip,
            rule: f.rule,
            score: f.rule === 'bot_ua' || f.rule === 'device_blocked' ? 100 : 50,
            details: { userId: user.id, trackId: f.trackId, deviceId: device?.id ?? null },
            excludeFromRoyalty: true,
          })),
        });
        this.logger.warn(
          {
            userId: user.id,
            rules: [...new Set(realFlags.map((f) => f.rule))],
            n: realFlags.length,
          },
          'play fraud signals',
        );
      }
      countedNow = mine.filter((r) => r.counted).length;
      return {
        accepted: mine.length,
        duplicates,
        counted: countedNow,
        rejected: rejected.sort((a, b) => a.index - b.index),
      };
    }
    return {
      accepted: 0,
      duplicates,
      counted: 0,
      rejected: rejected.sort((a, b) => a.index - b.index),
    };
  }

  /** "Yaqinda tinglangan": `historyClearedAt` dan keyingi, shaxsiy seans oraliqlaridan tashqari hodisalar. */
  async history(
    userId: string,
    q: { cursor?: string; limit: number },
  ): Promise<{ items: HistoryItem[]; nextCursor: string | null }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { historyClearedAt: true, preferences: true, hideExplicit: true },
    });
    const now = new Date();
    const floor = new Date(
      Math.max(now.getTime() - HISTORY_WINDOW_MS, user?.historyClearedAt?.getTime() ?? 0),
    );
    const c = decodeCursor(q.cursor);
    const hidden = privateIntervals(user?.preferences);
    const where: Prisma.PlayEventWhereInput = {
      userId,
      occurredAt: { gt: floor, lte: new Date(now.getTime() + 3600_000) },
      durationListenedMs: { gte: HISTORY_MIN_MS },
      AND: [
        ...hidden.map((i) => ({ NOT: { occurredAt: { gte: i.from, lte: i.to } } })),
        ...(c
          ? [{ OR: [{ occurredAt: { lt: c.t } }, { occurredAt: c.t, id: { lt: c.id } }] }]
          : []),
      ],
    };
    const events = await this.prisma.playEvent.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      select: { id: true, trackId: true, occurredAt: true },
    });
    const page = events.slice(0, q.limit);
    const tracks = await this.prisma.track.findMany({
      where: {
        id: { in: [...new Set(page.map((e) => e.trackId))] },
        ...visibleTrack(user?.hideExplicit ?? false),
      },
      include: TRACK_INCLUDE,
    });
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const liked = await this.catalog.likedSet(
      userId,
      tracks.map((t) => t.id),
    );
    const items = page.flatMap((e) => {
      const t = byId.get(e.trackId);
      return t
        ? [{ playedAt: e.occurredAt.toISOString(), track: this.catalog.toTrack(t, liked) }]
        : [];
    });
    const last = page[page.length - 1];
    return {
      items,
      nextCursor: events.length > q.limit && last ? encodeCursor(last.occurredAt, last.id) : null,
    };
  }

  async clearHistory(userId: string): Promise<{ clearedAt: string }> {
    const now = new Date();
    await this.prisma.user.update({ where: { id: userId }, data: { historyClearedAt: now } });
    return { clearedAt: now.toISOString() };
  }
}
