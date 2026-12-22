import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AnalyticsOverview, DashboardSummary } from '@zornavo/shared';
import Redis from 'ioredis';
import { z } from 'zod';
import { CurrentUser, RequirePermission } from '../../common/decorators/auth.decorators';
import { ApiZodQuery, ZodQuery } from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { ApprovalService } from '../approval.service';
import { cached } from '../ops/cache';
import { KNOWN_QUEUES, QueueRegistry } from '../ops/queue-registry';

const TZ = 'Asia/Tashkent';
const overviewQuery = z.object({ days: z.coerce.number().int().min(7).max(90).default(30) });
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/**
 * Analitika (faol foydalanuvchi = tinglash hodisasi bor foydalanuvchi; kunlar Toshkent vaqti bilan).
 * So'rovlar play_events partitsiyalarida vaqt oralig'i bilan cheklanadi va Redis'da keshlanadi (5–10 daqiqa).
 */
@ApiTags('admin-analytics')
@ApiBearerAuth()
@Controller('admin')
export class AdminAnalyticsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalService,
    private readonly queues: QueueRegistry,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @RequirePermission('dashboard.view')
  @Get('dashboard/summary')
  async dashboard(@CurrentUser() user: AuthUser): Promise<DashboardSummary> {
    const base = await cached(this.redis, 'analytics:dashboard', 60, () => this.computeDashboard());
    // Tasdiqlashlar — foydalanuvchining vakolatiga qarab (keshlanmaydi).
    const approvals = (await this.approvals.listFor(user, 'pending', 200)).length;
    return { ...base, pending: { ...base.pending, approvals } };
  }

  @RequirePermission('analytics.view')
  @Get('analytics/overview')
  @ApiZodQuery(overviewQuery)
  overview(@ZodQuery(overviewQuery) q: z.infer<typeof overviewQuery>): Promise<AnalyticsOverview> {
    return cached(this.redis, `analytics:overview:${q.days}`, 600, () => this.computeOverview(q.days));
  }

  private async computeDashboard(): Promise<DashboardSummary> {
    const since30 = new Date(Date.now() - 30 * 86400_000);
    const [[kpi], [rev], series, [pending], subs] = await Promise.all([
      this.prisma.$queryRaw<Array<{ dau: bigint; mau: bigint; plays_today: bigint; new_users: bigint }>>`
        SELECT count(DISTINCT user_id) FILTER (WHERE occurred_at >= date_trunc('day', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ}) AS dau,
               count(DISTINCT user_id) AS mau,
               count(*) FILTER (WHERE counted AND occurred_at >= date_trunc('day', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ}) AS plays_today,
               (SELECT count(*) FROM users WHERE created_at >= date_trunc('day', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ} AND deleted_at IS NULL) AS new_users
        FROM play_events WHERE occurred_at >= ${since30}`,
      this.prisma.$queryRaw<Array<{ revenue: bigint | null }>>`
        SELECT sum(amount_minor - refunded_minor) AS revenue FROM payments
        WHERE paid_at >= ${since30} AND status IN ('succeeded','partially_refunded','refunded') AND currency = 'UZS'`,
      this.prisma.$queryRaw<Array<{ d: Date; plays: bigint; users: bigint }>>`
        SELECT (occurred_at AT TIME ZONE ${TZ})::date AS d, count(*) FILTER (WHERE counted) AS plays, count(DISTINCT user_id) AS users
        FROM play_events WHERE occurred_at >= now() - interval '14 days' GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ moderation: bigint; reports: bigint; tickets: bigint; fraud: bigint }>>`
        SELECT (SELECT count(*) FROM moderation_items WHERE status IN ('pending','in_review','escalated')) AS moderation,
               (SELECT count(*) FROM reports WHERE status IN ('open','in_review')) AS reports,
               (SELECT count(*) FROM support_tickets WHERE status IN ('open','pending_staff')) AS tickets,
               (SELECT count(*) FROM fraud_flags WHERE status = 'open') AS fraud`,
      this.prisma.subscription.count({ where: { status: { in: ['active', 'trialing', 'past_due'] } } }),
    ]);
    let failedJobs = 0;
    await Promise.all(
      KNOWN_QUEUES.map(async (q) => {
        try {
          const c = await Promise.race([this.queues.get(q).getJobCounts('failed'), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000).unref())]);
          failedJobs += c.failed ?? 0;
        } catch {
          // Redis yo'q — 0
        }
      }),
    );
    return {
      kpis: { dau: n(kpi?.dau), mau: n(kpi?.mau), playsToday: n(kpi?.plays_today), newUsersToday: n(kpi?.new_users), activeSubscriptions: subs, revenue30dMinor: (rev?.revenue ?? 0n).toString() },
      pending: { moderation: n(pending?.moderation), approvals: 0, reports: n(pending?.reports), tickets: n(pending?.tickets), fraud: n(pending?.fraud), failedJobs },
      playsSeries: series.map((r) => ({ date: r.d.toISOString().slice(0, 10), plays: n(r.plays), activeUsers: n(r.users) })),
      generatedAt: new Date().toISOString(),
    };
  }

  private async computeOverview(days: number): Promise<AnalyticsOverview> {
    const [[rt], dau, cohorts, [funnel], top, zero, regions, platforms] = await Promise.all([
      this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(DISTINCT user_id) AS n FROM play_events WHERE occurred_at >= now() - interval '5 minutes'`,
      // Har kun uchun DAU, 7 va 30 kunlik sirpanuvchi oynada noyob foydalanuvchilar (WAU/MAU).
      this.prisma.$queryRaw<Array<{ d: Date; dau: bigint; wau: bigint; mau: bigint }>>`
        WITH act AS (
          SELECT DISTINCT user_id, (occurred_at AT TIME ZONE ${TZ})::date AS d
          FROM play_events WHERE occurred_at >= now() - make_interval(days => ${days + 30}::int)
        ), days AS (
          SELECT generate_series((now() AT TIME ZONE ${TZ})::date - ${days - 1}::int, (now() AT TIME ZONE ${TZ})::date, interval '1 day')::date AS d
        )
        SELECT days.d,
               count(DISTINCT act.user_id) FILTER (WHERE act.d = days.d) AS dau,
               count(DISTINCT act.user_id) FILTER (WHERE act.d > days.d - 7) AS wau,
               count(DISTINCT act.user_id) AS mau
        FROM days LEFT JOIN act ON act.d > days.d - 30 AND act.d <= days.d
        GROUP BY days.d ORDER BY days.d`,
      // Haftalik ro'yxatdan o'tish kogortalari (8 hafta): k-haftada tinglagan ulush.
      this.prisma.$queryRaw<Array<{ cohort: Date; size: bigint; wk: number; active: bigint }>>`
        WITH c AS (
          SELECT id, date_trunc('week', created_at AT TIME ZONE ${TZ})::date AS cohort FROM users
          WHERE created_at >= date_trunc('week', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ} - interval '7 weeks' AND deleted_at IS NULL
        ), sz AS (SELECT cohort, count(*) AS size FROM c GROUP BY 1),
        act AS (
          SELECT DISTINCT c.cohort, c.id, ((p.occurred_at AT TIME ZONE ${TZ})::date - c.cohort) / 7 AS wk
          FROM c JOIN play_events p ON p.user_id = c.id
          WHERE p.occurred_at >= date_trunc('week', now() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ} - interval '7 weeks'
        )
        SELECT sz.cohort, sz.size, COALESCE(act.wk, 0)::int AS wk, count(act.id) AS active
        FROM sz LEFT JOIN act ON act.cohort = sz.cohort GROUP BY 1, 2, 3 ORDER BY 1, 3`,
      this.prisma.$queryRaw<Array<{ signups: bigint; played: bigint; engaged: bigint; premium: bigint }>>`
        WITH u AS (SELECT id FROM users WHERE created_at >= now() - make_interval(days => ${days}::int) AND deleted_at IS NULL),
        pc AS (SELECT user_id, count(*) AS plays FROM play_events WHERE occurred_at >= now() - make_interval(days => ${days}::int) AND counted AND user_id IN (SELECT id FROM u) GROUP BY 1)
        SELECT (SELECT count(*) FROM u) AS signups,
               (SELECT count(*) FROM pc) AS played,
               (SELECT count(*) FROM pc WHERE plays >= 5) AS engaged,
               (SELECT count(DISTINCT s.user_id) FROM subscriptions s WHERE s.user_id IN (SELECT id FROM u) AND s.status IN ('active','trialing','past_due','canceled','expired')) AS premium`,
      this.prisma.$queryRaw<Array<{ q: string; c: bigint }>>`
        SELECT lower(trim(query)) AS q, count(*) AS c FROM search_history WHERE created_at >= now() - make_interval(days => ${days}::int) GROUP BY 1 ORDER BY 2 DESC LIMIT 20`,
      // Natijaga bosilmagan qidiruvlar (nol natija jurnali yo'q — eng yaqin ko'rsatkich).
      this.prisma.$queryRaw<Array<{ q: string; c: bigint }>>`
        SELECT lower(trim(query)) AS q, count(*) AS c FROM search_history WHERE created_at >= now() - make_interval(days => ${days}::int) GROUP BY 1
        HAVING count(*) FILTER (WHERE clicked_id IS NOT NULL) = 0 ORDER BY 2 DESC LIMIT 20`,
      this.prisma.$queryRaw<Array<{ name: string | null; users: bigint }>>`
        SELECT COALESCE(NULLIF(city, ''), region_code, country_code) AS name, count(DISTINCT user_id) AS users
        FROM play_events WHERE occurred_at >= now() - make_interval(days => ${days}::int) GROUP BY 1 ORDER BY 2 DESC LIMIT 15`,
      this.prisma.$queryRaw<Array<{ platform: string | null; users: bigint }>>`
        SELECT platform::text, count(DISTINCT user_id) AS users FROM play_events WHERE occurred_at >= now() - make_interval(days => ${days}::int) GROUP BY 1 ORDER BY 2 DESC`,
    ]);
    const byCohort = new Map<string, { size: number; weeks: number[] }>();
    for (const r of cohorts) {
      const key = r.cohort.toISOString().slice(0, 10);
      const cur = byCohort.get(key) ?? { size: n(r.size), weeks: [] };
      if (r.wk >= 0 && r.wk < 8 && cur.size) cur.weeks[r.wk] = Math.round((n(r.active) / cur.size) * 1000) / 10;
      byCohort.set(key, cur);
    }
    const totalPlatform = platforms.reduce((a, r) => a + n(r.users), 0);
    return {
      realtime: n(rt?.n),
      dau: dau.map((r) => ({ date: r.d.toISOString().slice(0, 10), dau: n(r.dau), wau: n(r.wau), mau: n(r.mau) })),
      cohorts: [...byCohort.entries()].map(([cohort, v]) => {
        const maxWeeks = Math.floor((Date.now() - new Date(cohort).getTime()) / (7 * 86400_000)) + 1;
        return { cohort, size: v.size, weeks: Array.from({ length: Math.min(8, maxWeeks) }, (_, i) => v.weeks[i] ?? 0) };
      }),
      funnel: [
        { step: 'signup', value: n(funnel?.signups) },
        { step: 'first_play', value: n(funnel?.played) },
        { step: 'engaged', value: n(funnel?.engaged) },
        { step: 'subscribed', value: n(funnel?.premium) },
      ],
      topSearches: top.map((r) => ({ query: r.q, count: n(r.c) })),
      zeroSearches: zero.map((r) => ({ query: r.q, count: n(r.c) })),
      regions: regions.map((r) => ({ name: r.name ?? '—', users: n(r.users) })),
      platforms: platforms.map((r) => ({ label: r.platform ?? 'other', value: totalPlatform ? Math.round((n(r.users) / totalPlatform) * 1000) / 10 : 0 })),
      generatedAt: new Date().toISOString(),
    };
  }
}
