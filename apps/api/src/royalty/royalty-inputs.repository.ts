import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { HolderType, PlaySegment, RevenueLine, TrackPlayTotals } from './royalty-calc';
import type { PlayWindow } from './royalty-rules';

export interface HoldRow {
  id: string;
  trackId: string;
  validFrom: Date;
  validTo: Date | null;
  resolution: string | null;
}

export interface SplitRow {
  id: string;
  trackId: string;
  holderType: HolderType;
  holderId: string;
  shareBps: number;
  validFrom: Date;
  validTo: Date | null;
}

/**
 * Royalti run kirimlarini xom `play_events` dan yig'adi (agregatlardan emas — audit va qayta hisob uchun).
 * Hammasi SQL'da agregatlanadi: Node'ga faqat (trek × split × hold) qatorlari keladi.
 *
 * Tasnif (FRAUD_RULES_VERSION bilan bog'liq — qoidalar o'zgarsa versiyani oshiring):
 *  - excluded: counted = false, tinglangan ms < min_play_seconds, play_events.fraud_flagged, yoki
 *    exclude_from_royalty = true va dismissed bo'lmagan fraud_flags: hodisa (id + occurred_at), foydalanuvchi,
 *    qurilma, trek, artist yoki IP (`ip <<= flag.ip`, CIDR ham) — flag davri (period_start/end) ichida;
 *  - held: excluded emas va trekning royalty_holds oynasida (bir nechta bo'lsa eng birinchi valid_from, id);
 *  - counted: qolganlari.
 * To'lovchi: ijro vaqtida amal qilgan track_rights_splits (LEFT JOIN — bir hodisa bir nechta split qatoriga),
 * split bo'lmasa — play_events.rights_holder_* snapshot'i (100%).
 */
@Injectable()
export class RoyaltyInputsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private windowsCte(windows: PlayWindow[], cutoff: Date, minPlayMs: number): Prisma.Sql {
    const rows = windows.map(
      (w) =>
        Prisma.sql`(${w.start}::timestamptz, ${w.end}::timestamptz, ${w.receivedAfter}::timestamptz, ${w.receivedAtOrBefore}::timestamptz)`,
    );
    return Prisma.sql`
      WITH win(lo, hi, recv_after, recv_upto) AS (VALUES ${Prisma.join(rows)}),
      p AS (
        SELECT pe.id, pe.occurred_at, pe.received_at, pe.track_id, pe.user_id, pe.device_id, pe.artist_id, pe.ip,
               pe.rights_holder_type::text AS rights_holder_type, pe.rights_holder_id, pe.is_premium,
               pe.counted, pe.duration_listened_ms, pe.fraud_flagged
        FROM play_events pe
        JOIN win w ON pe.occurred_at >= w.lo AND pe.occurred_at < w.hi
         AND (w.recv_after IS NULL OR pe.received_at > w.recv_after)
         AND (w.recv_upto IS NULL OR pe.received_at <= w.recv_upto)
        WHERE pe.received_at <= ${cutoff}::timestamptz
      ),
      c AS (
        SELECT p.*,
          CASE WHEN NOT p.counted OR p.duration_listened_ms < ${minPlayMs} OR p.fraud_flagged OR EXISTS (
            SELECT 1 FROM fraud_flags f
            WHERE f.exclude_from_royalty AND f.status <> 'dismissed'
              AND (f.period_start IS NULL OR p.occurred_at >= f.period_start)
              AND (f.period_end IS NULL OR p.occurred_at < f.period_end)
              AND (
                (f.target_type = 'play_event' AND f.target_id = p.id AND (f.target_occurred_at IS NULL OR f.target_occurred_at = p.occurred_at))
                OR (f.target_type = 'user' AND f.target_id = p.user_id)
                OR (f.target_type = 'device' AND f.target_id = p.device_id)
                OR (f.target_type = 'track' AND f.target_id = p.track_id)
                OR (f.target_type = 'artist' AND f.target_id = p.artist_id)
                OR (f.target_type = 'ip' AND f.ip IS NOT NULL AND p.ip IS NOT NULL AND p.ip <<= f.ip)
              )
          ) THEN 'x' ELSE 'c' END AS cls,
          (SELECT h.id FROM royalty_holds h
            WHERE h.track_id = p.track_id AND h.valid_from <= p.occurred_at AND (h.valid_to IS NULL OR h.valid_to > p.occurred_at)
            ORDER BY h.valid_from, h.id LIMIT 1) AS hold_id
        FROM p
      )`;
  }

  async trackTotals(
    windows: PlayWindow[],
    cutoff: Date,
    minPlayMs: number,
  ): Promise<{ tracks: TrackPlayTotals[]; maxReceivedAt: Date | null }> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        track_id: string;
        counted: bigint;
        held: bigint;
        excluded: bigint;
        premium: bigint;
        max_recv: Date | null;
      }>
    >`
      ${this.windowsCte(windows, cutoff, minPlayMs)}
      SELECT track_id::text,
        count(*) FILTER (WHERE cls = 'c' AND hold_id IS NULL)::bigint AS counted,
        count(*) FILTER (WHERE cls = 'c' AND hold_id IS NOT NULL)::bigint AS held,
        count(*) FILTER (WHERE cls = 'x')::bigint AS excluded,
        count(*) FILTER (WHERE cls = 'c' AND is_premium)::bigint AS premium,
        max(received_at) AS max_recv
      FROM c GROUP BY track_id ORDER BY track_id`;
    let maxReceivedAt: Date | null = null;
    for (const r of rows)
      if (r.max_recv && (!maxReceivedAt || r.max_recv > maxReceivedAt)) maxReceivedAt = r.max_recv;
    return {
      tracks: rows.map((r) => ({
        trackId: r.track_id,
        counted: BigInt(r.counted),
        held: BigInt(r.held),
        excluded: BigInt(r.excluded),
        premium: BigInt(r.premium),
      })),
      maxReceivedAt,
    };
  }

  async segments(windows: PlayWindow[], cutoff: Date, minPlayMs: number): Promise<PlaySegment[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        track_id: string;
        split_id: string | null;
        holder_type: HolderType;
        holder_id: string;
        share_bps: number;
        hold_id: string | null;
        plays: bigint;
        premium: bigint;
      }>
    >`
      ${this.windowsCte(windows, cutoff, minPlayMs)}
      SELECT c.track_id::text, s.id::text AS split_id,
        COALESCE(s.holder_type::text, c.rights_holder_type) AS holder_type,
        COALESCE(s.artist_id, s.label_id, c.rights_holder_id)::text AS holder_id,
        COALESCE(s.share_bps, 10000)::int AS share_bps,
        c.hold_id::text AS hold_id,
        count(*)::bigint AS plays,
        count(*) FILTER (WHERE c.is_premium)::bigint AS premium
      FROM c
      LEFT JOIN track_rights_splits s ON s.track_id = c.track_id AND s.valid_from <= c.occurred_at AND (s.valid_to IS NULL OR s.valid_to > c.occurred_at)
      WHERE c.cls = 'c'
      GROUP BY 1, 2, 3, 4, 5, 6
      ORDER BY 1, 2, 3, 4, 6`;
    return rows.map((r) => ({
      trackId: r.track_id,
      splitId: r.split_id,
      holderType: r.holder_type,
      holderId: r.holder_id,
      shareBps: Number(r.share_bps),
      holdId: r.hold_id,
      plays: BigInt(r.plays),
      premium: BigInt(r.premium),
    }));
  }

  async holdsFor(trackIds: string[], from: Date, to: Date): Promise<HoldRow[]> {
    if (!trackIds.length) return [];
    return this.prisma.royaltyHold.findMany({
      where: {
        trackId: { in: trackIds },
        validFrom: { lt: to },
        OR: [{ validTo: null }, { validTo: { gt: from } }],
      },
      select: { id: true, trackId: true, validFrom: true, validTo: true, resolution: true },
      orderBy: { id: 'asc' },
    });
  }

  async splitsFor(trackIds: string[], from: Date, to: Date): Promise<SplitRow[]> {
    if (!trackIds.length) return [];
    const rows = await this.prisma.trackRightsSplit.findMany({
      where: {
        trackId: { in: trackIds },
        validFrom: { lt: to },
        OR: [{ validTo: null }, { validTo: { gt: from } }],
      },
      orderBy: { id: 'asc' },
    });
    return rows.map((s) => ({
      id: s.id,
      trackId: s.trackId,
      holderType: s.holderType,
      holderId: (s.artistId ?? s.labelId)!,
      shareBps: s.shareBps,
      validFrom: s.validFrom,
      validTo: s.validTo,
    }));
  }

  async revenueLines(periodId: string): Promise<RevenueLine[]> {
    const rows = await this.prisma.royaltyRevenueInput.findMany({
      where: { periodId },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      source: r.source,
      grossMinor: r.grossMinor,
      feesMinor: r.feesMinor,
      taxesMinor: r.taxesMinor,
    }));
  }
}
