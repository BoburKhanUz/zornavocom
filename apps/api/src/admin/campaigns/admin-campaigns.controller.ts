import { Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, type PushCampaign } from '@prisma/client';
import {
  JOBS,
  LOCALES,
  QUEUES,
  pushAudienceSchema,
  pushCampaignUpsertSchema,
  type PushCampaignDetail,
  type PushCampaignRow,
} from '@zornavo/shared';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { CurrentUser, RequirePermission } from '../../common/decorators/auth.decorators';
import { ApiZodBody, ZodBody } from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueProducer } from '../../queues/queue-producer.service';

/**
 * Worker kontrakti: JOBS.sendCampaign (`notifications` navbati) — worker NotificationsProcessor.sendCampaign
 * bo'laklab yuboradi. jobId `campaign-<id>-start` — worker dispatcher'i (rejalashtirilgan kampaniyalarni skanerlash)
 * bilan bir xil, shuning uchun dublikat bo'lmaydi.
 */
export const campaignStartJobId = (id: string) => `campaign-${id}-start`;

type Audience = z.infer<typeof pushAudienceSchema>;
type Stats = PushCampaignDetail['stats'];
const EMPTY_STATS: Stats = { targeted: 0, sent: 0, delivered: 0, opened: 0, failed: 0 };
const patchSchema = pushCampaignUpsertSchema.partial();
const scheduleSchema = z.object({ sendAt: z.string().datetime().nullish() });

/**
 * Push/bildirishnoma kampaniyalari: 4 tilda matn, segment, jadval, oldindan ko'rish (auditoriya hajmi),
 * yuborish — `notifications` navbatiga job (W7 worker yuboradi), yetkazish statistikasi notification_deliveries dan.
 */
@ApiTags('admin-notifications')
@ApiBearerAuth()
@RequirePermission('notifications.send')
@Controller('admin')
export class AdminCampaignsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueProducer,
  ) {}

  /** `useResource('pushCampaigns')` — pushCampaignSchema ko'rinishi. */
  @Get('pushCampaigns')
  async list(): Promise<PushCampaignRow[]> {
    const rows = await this.prisma.pushCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const stats = await this.deliveryStats(rows.map((r) => r.id));
    return rows.map((r) => {
      const st = stats.get(r.id) ?? (r.stats as Stats | null) ?? EMPTY_STATS;
      const c = content(r);
      return {
        id: r.id,
        title: c.title['uz-Latn'] ?? r.name,
        body: c.body['uz-Latn'] ?? '',
        segment: audienceOf(r).segment,
        status:
          r.status === 'sent' || r.status === 'sending'
            ? 'sent'
            : r.status === 'scheduled'
              ? 'scheduled'
              : 'draft',
        sendAt: (r.scheduledAt ?? r.startedAt ?? r.createdAt).toISOString(),
        reach: st.sent || st.targeted,
        opened: st.opened,
      };
    });
  }

  @Get('push-campaigns/:id')
  async get(@Param('id', new ParseUUIDPipe()) id: string): Promise<PushCampaignDetail> {
    return this.detail(await this.must(id));
  }

  @Audit('push_campaign.create', { entityType: 'push_campaign' })
  @Post('push-campaigns')
  @ApiZodBody(pushCampaignUpsertSchema)
  async create(
    @ZodBody(pushCampaignUpsertSchema) b: z.infer<typeof pushCampaignUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<PushCampaignDetail> {
    const row = await this.prisma.pushCampaign.create({
      data: {
        name: b.name,
        channels: ['push', 'in_app'],
        contentI18n: toContent(b.title, b.body),
        data: b.deepLink ? { deepLink: b.deepLink } : Prisma.JsonNull,
        segment: b.audience as Prisma.InputJsonValue,
        createdById: user.id,
        status: 'draft',
      },
    });
    if (b.scheduledAt) return this.schedule(row.id, { sendAt: b.scheduledAt }, user);
    return this.detail(row);
  }

  @Audit('push_campaign.update', { entityType: 'push_campaign', entityIdParam: 'id' })
  @Patch('push-campaigns/:id')
  @ApiZodBody(patchSchema)
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(patchSchema) b: z.infer<typeof patchSchema>,
  ): Promise<PushCampaignDetail> {
    const cur = await this.must(id);
    if (cur.status !== 'draft')
      throw Errors.conflict('CAMPAIGN_NOT_EDITABLE', 'Faqat qoralamani tahrirlash mumkin');
    const c = content(cur);
    const row = await this.prisma.pushCampaign.update({
      where: { id },
      data: {
        ...(b.name ? { name: b.name } : {}),
        ...(b.title || b.body
          ? { contentI18n: toContent(b.title ?? c.title, b.body ?? c.body) }
          : {}),
        ...(b.deepLink !== undefined
          ? { data: b.deepLink ? { deepLink: b.deepLink } : Prisma.JsonNull }
          : {}),
        ...(b.audience ? { segment: b.audience as Prisma.InputJsonValue } : {}),
      },
    });
    return this.detail(row);
  }

  /** Auditoriya hajmi (faol push tokenli foydalanuvchilar), til va platforma bo'yicha. */
  @Post('push-campaigns/preview')
  @ApiZodBody(pushAudienceSchema)
  async preview(@ZodBody(pushAudienceSchema) a: Audience) {
    const rows = await this.prisma.$queryRaw<
      Array<{ users: bigint; tokens: bigint; locale: string; platform: string }>
    >(
      Prisma.sql`SELECT count(DISTINCT t.user_id) AS users, count(*) AS tokens, t.loc AS locale, t.plat AS platform
                 FROM (${audienceSql(a)}) t GROUP BY t.loc, t.plat`,
    );
    const [total] = await this.prisma.$queryRaw<Array<{ n: bigint }>>(
      Prisma.sql`SELECT count(DISTINCT t.user_id) AS n FROM (${audienceSql(a)}) t`,
    );
    const byLocale: Record<string, number> = {};
    const byPlatform: Record<string, number> = {};
    let tokens = 0;
    for (const r of rows) {
      byLocale[r.locale] = (byLocale[r.locale] ?? 0) + Number(r.users);
      byPlatform[r.platform] = (byPlatform[r.platform] ?? 0) + Number(r.tokens);
      tokens += Number(r.tokens);
    }
    return { audienceSize: Number(total?.n ?? 0n), tokens, byLocale, byPlatform };
  }

  /** Rejalashtirish yoki darhol yuborish (`sendAt` bo'sh): navbatga kechiktirilgan job. Takroriy chaqiruv — bitta job. */
  @Audit('push_campaign.schedule', { entityType: 'push_campaign', entityIdParam: 'id' })
  @Post('push-campaigns/:id/schedule')
  @ApiZodBody(scheduleSchema)
  async schedule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(scheduleSchema) b: z.infer<typeof scheduleSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<PushCampaignDetail> {
    const cur = await this.must(id);
    if (!['draft', 'scheduled'].includes(cur.status))
      throw Errors.conflict(
        'CAMPAIGN_NOT_SCHEDULABLE',
        'Kampaniya allaqachon yuborilgan yoki bekor qilingan',
      );
    const at = b.sendAt ? new Date(b.sendAt) : new Date();
    if (at.getTime() < Date.now() - 60_000)
      throw Errors.badRequest('SEND_AT_IN_PAST', "Vaqt o'tib ketgan");
    if (at.getTime() > Date.now() + 90 * 86400_000)
      throw Errors.badRequest('SEND_AT_TOO_FAR', "Ko'pi bilan 90 kun oldin rejalashtiriladi");
    const [aud] = await this.prisma.$queryRaw<Array<{ n: bigint }>>(
      Prisma.sql`SELECT count(DISTINCT t.user_id) AS n FROM (${audienceSql(audienceOf(cur))}) t`,
    );
    const row = await this.prisma.pushCampaign.update({
      where: { id },
      data: {
        status: 'scheduled',
        scheduledAt: at,
        approvedById: user.id,
        stats: { ...EMPTY_STATS, targeted: Number(aud?.n ?? 0n) },
      },
    });
    const jobId = campaignStartJobId(id);
    const existing = await this.queues.getJob(QUEUES.notifications, jobId);
    if (
      existing &&
      ((await existing.isDelayed()) ||
        (await existing.isCompleted()) ||
        (await existing.isFailed()))
    )
      await existing.remove();
    await this.queues.add(
      JOBS.sendCampaign,
      { campaignId: id },
      { jobId, delay: Math.max(0, at.getTime() - Date.now()) },
    );
    return this.detail(row);
  }

  @Audit('push_campaign.cancel', { entityType: 'push_campaign', entityIdParam: 'id' })
  @Post('push-campaigns/:id/cancel')
  async cancel(@Param('id', new ParseUUIDPipe()) id: string): Promise<PushCampaignDetail> {
    const cur = await this.must(id);
    if (!['draft', 'scheduled'].includes(cur.status))
      throw Errors.conflict(
        'CAMPAIGN_NOT_CANCELLABLE',
        "Yuborilayotgan kampaniyani bekor qilib bo'lmaydi",
      );
    const job = await this.queues.getJob(QUEUES.notifications, campaignStartJobId(id));
    if (job && (await job.isDelayed())) await job.remove();
    return this.detail(
      await this.prisma.pushCampaign.update({ where: { id }, data: { status: 'cancelled' } }),
    );
  }

  // ----------------------------------------------------------------

  private async must(id: string): Promise<PushCampaign> {
    const row = await this.prisma.pushCampaign.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Kampaniya topilmadi');
    return row;
  }

  private async detail(r: PushCampaign): Promise<PushCampaignDetail> {
    const live = (await this.deliveryStats([r.id])).get(r.id);
    const stored = (r.stats as Stats | null) ?? EMPTY_STATS;
    const c = content(r);
    return {
      id: r.id,
      name: r.name,
      title: c.title,
      body: c.body,
      deepLink: ((r.data as { deepLink?: string } | null) ?? {}).deepLink ?? null,
      audience: audienceOf(r),
      status: r.status,
      scheduledAt: r.scheduledAt?.toISOString() ?? null,
      sentAt: r.completedAt?.toISOString() ?? r.startedAt?.toISOString() ?? null,
      stats: live ? { ...live, targeted: stored.targeted || live.targeted } : stored,
    };
  }

  /** Yetkazish statistikasi notifications → notification_deliveries (campaign_id indeksi bilan). */
  private async deliveryStats(ids: string[]): Promise<Map<string, Stats>> {
    const out = new Map<string, Stats>();
    if (!ids.length) return out;
    const rows = await this.prisma.$queryRaw<
      Array<{
        campaign_id: string;
        targeted: bigint;
        opened: bigint;
        sent: bigint;
        delivered: bigint;
        failed: bigint;
      }>
    >`
      SELECT n.campaign_id::text,
             count(DISTINCT n.id) AS targeted,
             count(DISTINCT n.id) FILTER (WHERE n.read_at IS NOT NULL) AS opened,
             count(d.id) FILTER (WHERE d.status IN ('sent','delivered')) AS sent,
             count(d.id) FILTER (WHERE d.status = 'delivered') AS delivered,
             count(d.id) FILTER (WHERE d.status = 'failed') AS failed
      FROM notifications n LEFT JOIN notification_deliveries d ON d.notification_id = n.id
      WHERE n.campaign_id = ANY(${ids}::uuid[]) GROUP BY 1`;
    for (const r of rows)
      out.set(r.campaign_id, {
        targeted: Number(r.targeted),
        sent: Number(r.sent),
        delivered: Number(r.delivered),
        opened: Number(r.opened),
        failed: Number(r.failed),
      });
    return out;
  }
}

function toContent(title: Record<string, string>, body: Record<string, string>) {
  return Object.fromEntries(
    LOCALES.map((l) => [l, { title: title[l] ?? '', body: body[l] ?? '' }]),
  ) as Prisma.InputJsonValue;
}

function content(r: PushCampaign): { title: Record<string, string>; body: Record<string, string> } {
  const c = (r.contentI18n as Record<string, { title?: string; body?: string }> | null) ?? {};
  const title: Record<string, string> = {};
  const body: Record<string, string> = {};
  for (const l of LOCALES) {
    title[l] = c[l]?.title ?? '';
    body[l] = c[l]?.body ?? '';
  }
  return { title, body };
}

function audienceOf(r: PushCampaign): Audience {
  const parsed = pushAudienceSchema.safeParse(r.segment);
  return parsed.success ? parsed.data : { segment: 'all', locales: [], platforms: [], plans: [] };
}

/**
 * Auditoriya SQL'i: faol (bekor qilinmagan) push tokenlar × foydalanuvchi filtrlari. Natija ustunlari:
 * user_id, loc (token tili yoki foydalanuvchi tili), plat (qurilma platformasi yoki provayderdan). Worker ham shu
 * qoidalar bilan tanlashi kerak (segment JSON: {segment, locales, platforms, plans, inactiveDays}).
 */
export function audienceSql(a: Audience): Prisma.Sql {
  const conds: Prisma.Sql[] = [
    Prisma.sql`t.revoked_at IS NULL`,
    Prisma.sql`u.deleted_at IS NULL`,
    Prisma.sql`u.status = 'active'`,
  ];
  const plat = Prisma.sql`COALESCE(dv.platform::text, CASE t.provider WHEN 'apns' THEN 'ios' WHEN 'web_push' THEN 'web' ELSE 'android' END)`;
  const loc = Prisma.sql`COALESCE(t.locale, u.locale)`;
  if (a.segment === 'free')
    conds.push(Prisma.sql`(u.premium_until IS NULL OR u.premium_until < now())`);
  if (a.segment === 'premium') conds.push(Prisma.sql`u.premium_until >= now()`);
  if (a.segment === 'inactive7')
    conds.push(
      Prisma.sql`(u.last_active_at IS NULL OR u.last_active_at < now() - interval '7 days')`,
    );
  if (a.segment === 'artists')
    conds.push(Prisma.sql`EXISTS (SELECT 1 FROM artist_members am WHERE am.user_id = u.id)`);
  if (a.inactiveDays)
    conds.push(
      Prisma.sql`(u.last_active_at IS NULL OR u.last_active_at < now() - make_interval(days => ${a.inactiveDays}::int))`,
    );
  if (a.locales.length) conds.push(Prisma.sql`${loc} = ANY(${a.locales}::text[])`);
  if (a.platforms.length) conds.push(Prisma.sql`${plat} = ANY(${a.platforms}::text[])`);
  if (a.plans.length) {
    conds.push(Prisma.sql`EXISTS (SELECT 1 FROM subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.user_id = u.id AND s.status IN ('active','trialing','past_due') AND p.code = ANY(${a.plans}::text[]))`);
  }
  return Prisma.sql`SELECT t.user_id, ${loc} AS loc, ${plat} AS plat
    FROM push_tokens t JOIN users u ON u.id = t.user_id LEFT JOIN devices dv ON dv.id = t.device_id
    WHERE ${Prisma.join(conds, ' AND ')}`;
}
