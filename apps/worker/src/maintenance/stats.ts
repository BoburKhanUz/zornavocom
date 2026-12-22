import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../api/src/prisma/prisma.service';

/** YYYY-MM-DD (UTC) → [kun boshi, keyingi kun boshi). Bo'sh — kecha (UTC). */
export function utcDay(date?: string): { day: string; start: Date; end: Date } {
  const base = date ? new Date(`${date}T00:00:00.000Z`) : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() - 1));
  if (Number.isNaN(base.getTime())) throw new Error(`noto'g'ri sana: ${date}`);
  const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  const end = new Date(start.getTime() + 86400_000);
  return { day: start.toISOString().slice(0, 10), start, end };
}

/** "Hisoblangan" tinglash: counted va firibgarlik belgisi yo'q (royalti bilan bir xil ta'rif). */
const COUNTED = Prisma.sql`counted AND NOT fraud_flagged`;

/**
 * Kunlik agregatlar `play_events` dan (UTC kun — partitsiya chegaralari bilan bir xil): daily_track_stats,
 * daily_artist_stats (demografiya bilan), daily_platform_stats; artistlarning oylik tinglovchilari (28 kun).
 * Idempotent: `ON CONFLICT DO UPDATE` — kunni qayta hisoblash (kechikkan hodisalar) xavfsiz.
 */
@Injectable()
export class StatsAggregator {
  constructor(private readonly prisma: PrismaService) {}

  async aggregate(date?: string): Promise<{ day: string; tracks: number; artists: number }> {
    const { day, start, end } = utcDay(date);
    const tracks = await this.prisma.$executeRaw(Prisma.sql`
      WITH ev AS (
        SELECT track_id, user_id, source::text AS source, country_code, city, platform::text AS platform,
               duration_listened_ms, skipped, is_premium, (${COUNTED}) AS ok
        FROM play_events WHERE occurred_at >= ${start} AND occurred_at < ${end}
      ),
      base AS (
        SELECT track_id,
               count(*) FILTER (WHERE ok) AS plays, count(*) AS total,
               count(DISTINCT user_id) FILTER (WHERE ok) AS listeners,
               coalesce(sum(duration_listened_ms), 0) AS listen_ms,
               count(*) FILTER (WHERE skipped) AS skips,
               count(*) FILTER (WHERE ok AND is_premium) AS premium
        FROM ev GROUP BY track_id
      ),
      src AS (SELECT track_id, jsonb_object_agg(source, c) j FROM (SELECT track_id, source, count(*) c FROM ev WHERE ok GROUP BY 1, 2) x GROUP BY 1),
      ctry AS (SELECT track_id, jsonb_object_agg(country_code, c) j FROM (SELECT track_id, country_code, count(*) c FROM ev WHERE ok AND country_code IS NOT NULL GROUP BY 1, 2) x GROUP BY 1),
      cty AS (
        SELECT track_id, jsonb_object_agg(city, c) j FROM (
          SELECT track_id, city, c, row_number() OVER (PARTITION BY track_id ORDER BY c DESC) rn
          FROM (SELECT track_id, city, count(*) c FROM ev WHERE ok AND city IS NOT NULL GROUP BY 1, 2) y
        ) x WHERE rn <= 50 GROUP BY 1
      ),
      plt AS (SELECT track_id, jsonb_object_agg(platform, c) j FROM (SELECT track_id, platform, count(*) c FROM ev WHERE ok AND platform IS NOT NULL GROUP BY 1, 2) x GROUP BY 1),
      lk AS (SELECT track_id, count(*) c FROM track_likes WHERE created_at >= ${start} AND created_at < ${end} GROUP BY 1),
      pa AS (SELECT track_id, count(*) c FROM playlist_tracks WHERE added_at >= ${start} AND added_at < ${end} GROUP BY 1),
      sh AS (SELECT target_id AS track_id, count(*) c FROM shares WHERE target_type = 'track' AND created_at >= ${start} AND created_at < ${end} GROUP BY 1),
      ids AS (SELECT track_id FROM base UNION SELECT track_id FROM lk UNION SELECT track_id FROM pa UNION SELECT track_id FROM sh)
      INSERT INTO daily_track_stats (date, track_id, plays, streams_total, unique_listeners, listen_ms, skips, likes, playlist_adds, shares,
                                     premium_plays, by_source, by_country, by_city, by_platform, updated_at)
      SELECT ${day}::date, ids.track_id, coalesce(b.plays, 0), coalesce(b.total, 0), coalesce(b.listeners, 0), coalesce(b.listen_ms, 0),
             coalesce(b.skips, 0), coalesce(lk.c, 0), coalesce(pa.c, 0), coalesce(sh.c, 0), coalesce(b.premium, 0),
             src.j, ctry.j, cty.j, plt.j, now()
      FROM ids
      JOIN tracks t ON t.id = ids.track_id
      LEFT JOIN base b ON b.track_id = ids.track_id
      LEFT JOIN src ON src.track_id = ids.track_id
      LEFT JOIN ctry ON ctry.track_id = ids.track_id
      LEFT JOIN cty ON cty.track_id = ids.track_id
      LEFT JOIN plt ON plt.track_id = ids.track_id
      LEFT JOIN lk ON lk.track_id = ids.track_id
      LEFT JOIN pa ON pa.track_id = ids.track_id
      LEFT JOIN sh ON sh.track_id = ids.track_id
      ON CONFLICT (date, track_id) DO UPDATE SET
        plays = EXCLUDED.plays, streams_total = EXCLUDED.streams_total, unique_listeners = EXCLUDED.unique_listeners,
        listen_ms = EXCLUDED.listen_ms, skips = EXCLUDED.skips, likes = EXCLUDED.likes, playlist_adds = EXCLUDED.playlist_adds,
        shares = EXCLUDED.shares, premium_plays = EXCLUDED.premium_plays, by_source = EXCLUDED.by_source,
        by_country = EXCLUDED.by_country, by_city = EXCLUDED.by_city, by_platform = EXCLUDED.by_platform, updated_at = now()`);

    const artists = await this.prisma.$executeRaw(Prisma.sql`
      WITH ev AS (
        SELECT e.artist_id, e.user_id, e.source::text AS source, e.country_code, e.city, e.platform::text AS platform, e.duration_listened_ms
        FROM play_events e WHERE e.occurred_at >= ${start} AND e.occurred_at < ${end} AND e.artist_id IS NOT NULL AND e.counted AND NOT e.fraud_flagged
      ),
      base AS (SELECT artist_id, count(*) plays, count(DISTINCT user_id) listeners, coalesce(sum(duration_listened_ms), 0) listen_ms FROM ev GROUP BY 1),
      src AS (SELECT artist_id, jsonb_object_agg(source, c) j FROM (SELECT artist_id, source, count(*) c FROM ev GROUP BY 1, 2) x GROUP BY 1),
      ctry AS (SELECT artist_id, jsonb_object_agg(country_code, c) j FROM (SELECT artist_id, country_code, count(*) c FROM ev WHERE country_code IS NOT NULL GROUP BY 1, 2) x GROUP BY 1),
      cty AS (
        SELECT artist_id, jsonb_object_agg(city, c) j FROM (
          SELECT artist_id, city, c, row_number() OVER (PARTITION BY artist_id ORDER BY c DESC) rn
          FROM (SELECT artist_id, city, count(*) c FROM ev WHERE city IS NOT NULL GROUP BY 1, 2) y
        ) x WHERE rn <= 50 GROUP BY 1
      ),
      plt AS (SELECT artist_id, jsonb_object_agg(platform, c) j FROM (SELECT artist_id, platform, count(*) c FROM ev WHERE platform IS NOT NULL GROUP BY 1, 2) x GROUP BY 1),
      listeners AS (SELECT DISTINCT artist_id, user_id FROM ev),
      demo AS (
        SELECT l.artist_id,
               CASE
                 WHEN u.birth_date IS NULL THEN 'unknown'
                 WHEN age(${start}::date, u.birth_date) < interval '18 years' THEN '<18'
                 WHEN age(${start}::date, u.birth_date) < interval '25 years' THEN '18-24'
                 WHEN age(${start}::date, u.birth_date) < interval '35 years' THEN '25-34'
                 WHEN age(${start}::date, u.birth_date) < interval '45 years' THEN '35-44'
                 WHEN age(${start}::date, u.birth_date) < interval '55 years' THEN '45-54'
                 ELSE '55+'
               END AS band,
               coalesce(u.gender::text, 'undisclosed') AS gender
        FROM listeners l JOIN users u ON u.id = l.user_id
      ),
      ages AS (SELECT artist_id, jsonb_object_agg(band, c) j FROM (SELECT artist_id, band, count(*) c FROM demo GROUP BY 1, 2) x GROUP BY 1),
      gens AS (SELECT artist_id, jsonb_object_agg(gender, c) j FROM (SELECT artist_id, gender, count(*) c FROM demo GROUP BY 1, 2) x GROUP BY 1),
      fol AS (SELECT artist_id, count(*) c FROM artist_follows WHERE created_at >= ${start} AND created_at < ${end} GROUP BY 1),
      lk AS (
        SELECT ta.artist_id, count(*) c FROM track_likes l JOIN track_artists ta ON ta.track_id = l.track_id AND ta.role = 'primary'
        WHERE l.created_at >= ${start} AND l.created_at < ${end} GROUP BY 1
      ),
      pa AS (
        SELECT ta.artist_id, count(*) c FROM playlist_tracks p JOIN track_artists ta ON ta.track_id = p.track_id AND ta.role = 'primary'
        WHERE p.added_at >= ${start} AND p.added_at < ${end} GROUP BY 1
      ),
      ids AS (SELECT artist_id FROM base UNION SELECT artist_id FROM fol UNION SELECT artist_id FROM lk UNION SELECT artist_id FROM pa)
      INSERT INTO daily_artist_stats (date, artist_id, plays, unique_listeners, listen_ms, new_followers, lost_followers, likes, playlist_adds,
                                      by_source, by_country, by_city, by_platform, by_age_band, by_gender, updated_at)
      SELECT ${day}::date, ids.artist_id, coalesce(b.plays, 0), coalesce(b.listeners, 0), coalesce(b.listen_ms, 0), coalesce(fol.c, 0), 0,
             coalesce(lk.c, 0), coalesce(pa.c, 0), src.j, ctry.j, cty.j, plt.j, ages.j, gens.j, now()
      FROM ids
      JOIN artists a ON a.id = ids.artist_id
      LEFT JOIN base b ON b.artist_id = ids.artist_id
      LEFT JOIN src ON src.artist_id = ids.artist_id
      LEFT JOIN ctry ON ctry.artist_id = ids.artist_id
      LEFT JOIN cty ON cty.artist_id = ids.artist_id
      LEFT JOIN plt ON plt.artist_id = ids.artist_id
      LEFT JOIN ages ON ages.artist_id = ids.artist_id
      LEFT JOIN gens ON gens.artist_id = ids.artist_id
      LEFT JOIN fol ON fol.artist_id = ids.artist_id
      LEFT JOIN lk ON lk.artist_id = ids.artist_id
      LEFT JOIN pa ON pa.artist_id = ids.artist_id
      ON CONFLICT (date, artist_id) DO UPDATE SET
        plays = EXCLUDED.plays, unique_listeners = EXCLUDED.unique_listeners, listen_ms = EXCLUDED.listen_ms,
        new_followers = EXCLUDED.new_followers, likes = EXCLUDED.likes, playlist_adds = EXCLUDED.playlist_adds,
        by_source = EXCLUDED.by_source, by_country = EXCLUDED.by_country, by_city = EXCLUDED.by_city,
        by_platform = EXCLUDED.by_platform, by_age_band = EXCLUDED.by_age_band, by_gender = EXCLUDED.by_gender, updated_at = now()`);

    await this.prisma.$executeRaw(Prisma.sql`
      WITH ev AS (SELECT user_id, platform::text AS platform, duration_listened_ms, (${COUNTED}) AS ok FROM play_events WHERE occurred_at >= ${start} AND occurred_at < ${end}),
      plt AS (SELECT jsonb_object_agg(platform, c) j FROM (SELECT platform, count(DISTINCT user_id) c FROM ev WHERE platform IS NOT NULL GROUP BY 1) x)
      INSERT INTO daily_platform_stats (date, active_users, new_users, plays, listen_ms, premium_users, new_subscriptions, revenue_minor, currency, by_platform, updated_at)
      SELECT ${day}::date,
        (SELECT count(DISTINCT user_id) FROM ev),
        (SELECT count(*) FROM users WHERE created_at >= ${start} AND created_at < ${end}),
        (SELECT count(*) FROM ev WHERE ok),
        (SELECT coalesce(sum(duration_listened_ms), 0) FROM ev),
        (SELECT count(*) FROM users WHERE premium_until >= ${end} AND deleted_at IS NULL),
        (SELECT count(*) FROM subscriptions WHERE created_at >= ${start} AND created_at < ${end} AND status IN ('active', 'trialing', 'past_due', 'canceled', 'expired')),
        (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE status = 'succeeded' AND paid_at >= ${start} AND paid_at < ${end} AND currency = 'UZS'),
        'UZS', (SELECT j FROM plt), now()
      ON CONFLICT (date) DO UPDATE SET
        active_users = EXCLUDED.active_users, new_users = EXCLUDED.new_users, plays = EXCLUDED.plays, listen_ms = EXCLUDED.listen_ms,
        premium_users = EXCLUDED.premium_users, new_subscriptions = EXCLUDED.new_subscriptions, revenue_minor = EXCLUDED.revenue_minor,
        by_platform = EXCLUDED.by_platform, updated_at = now()`);

    await this.updateMonthlyListeners(end);
    return { day, tracks, artists };
  }

  /** Artistning oylik tinglovchilari: oxirgi 28 kundagi noyob tinglovchilar (keshlangan hisoblagich). */
  async updateMonthlyListeners(until: Date): Promise<void> {
    const from = new Date(until.getTime() - 28 * 86400_000);
    await this.prisma.$executeRaw(Prisma.sql`
      WITH s AS (
        SELECT artist_id, count(DISTINCT user_id)::int n FROM play_events
        WHERE occurred_at >= ${from} AND occurred_at < ${until} AND artist_id IS NOT NULL AND ${COUNTED}
        GROUP BY artist_id
      )
      UPDATE artists a SET monthly_listeners = coalesce(s.n, 0), updated_at = now()
      FROM artists a2 LEFT JOIN s ON s.artist_id = a2.id
      WHERE a.id = a2.id AND a.monthly_listeners IS DISTINCT FROM coalesce(s.n, 0)`);
  }
}
