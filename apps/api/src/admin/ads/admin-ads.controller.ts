import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  Prisma,
  type AdCampaign,
  type AdCampaignStatus,
  type AdCreative,
  type Advertiser,
  type MediaAsset,
} from '@prisma/client';
import {
  adCampaignFieldsSchema,
  adCampaignUpsertSchema,
  adCreativePlacementsValid,
  adCreativeUploadSchema,
  adCreativeUpsertSchema,
  advertiserUpsertSchema,
  type AdCampaign as AdCampaignRow,
  type AdCreativeView,
  type AdStats,
  type AdvertiserView,
  partialPatch,
} from '@zornavo/shared';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { CurrentUser, RequirePermission } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { MediaService } from '../../media/media.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';

type UiStatus = AdCampaignRow['status'];
const toDbStatus: Record<UiStatus, AdCampaignStatus> = {
  draft: 'draft',
  scheduled: 'scheduled',
  active: 'active',
  paused: 'paused',
  ended: 'completed',
};
const statsQuery = z.object({ days: z.coerce.number().int().min(1).max(180).default(30) });
// PATCH: yuborilmagan maydonlar default bilan to'ldirilmaydi (partialPatch — Zod 3 `.partial()` semantikasi).
const campaignPatchSchema = partialPatch(adCampaignFieldsSchema);
const creativePatchSchema = partialPatch(adCreativeUpsertSchema);
const advertiserPatchSchema = partialPatch(advertiserUpsertSchema);

interface CampaignMeta {
  type?: AdCampaignRow['type'];
  clickUrl?: string;
}
interface FrequencyCap {
  everyNTracks?: number;
  perUserPerDay?: number | null;
}

/**
 * Reklama (hozircha ichki — reklamani admin qo'yadi): reklama beruvchilar, kampaniyalar (jadval, targeting,
 * chastota, limitlar), kreativlar (banner/audio/video/pleyer muqovasi; fayl — presigned yuklash), statistika
 * (ad_impressions / ad_clicks — oylik partitsiyalangan, (campaign_id, occurred_at) indeksi bilan).
 */
@ApiTags('admin-ads')
@ApiBearerAuth()
@RequirePermission('ads.manage')
@Controller('admin')
export class AdminAdsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly settings: SettingsService,
  ) {}

  // ---------------------------------------------------------------- reklama beruvchilar

  @Get('advertisers')
  async advertisers(): Promise<AdvertiserView[]> {
    const rows = await this.prisma.advertiser.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      take: 500,
      include: { _count: { select: { campaigns: true } } },
    });
    return rows.map((a) => advertiserView(a, a._count.campaigns));
  }

  @Audit('advertiser.create', { entityType: 'advertiser' })
  @Post('advertisers')
  @ApiZodBody(advertiserUpsertSchema)
  async createAdvertiser(
    @ZodBody(advertiserUpsertSchema) b: z.infer<typeof advertiserUpsertSchema>,
  ): Promise<AdvertiserView> {
    const a = await this.prisma.advertiser.create({
      data: {
        name: b.name,
        legalName: b.legalName ?? null,
        taxId: b.taxId ?? null,
        contactEmail: b.contactEmail ?? null,
        contactPhone: b.contactPhone ?? null,
        status: b.status,
      },
    });
    return advertiserView(a, 0);
  }

  @Audit('advertiser.update', { entityType: 'advertiser', entityIdParam: 'id' })
  @Patch('advertisers/:id')
  @ApiZodBody(advertiserPatchSchema)
  async updateAdvertiser(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(advertiserPatchSchema) b: Partial<z.infer<typeof advertiserUpsertSchema>>,
  ): Promise<AdvertiserView> {
    const exists = await this.prisma.advertiser.findFirst({ where: { id, deletedAt: null } });
    if (!exists) throw Errors.notFound('Reklama beruvchi topilmadi');
    const a = await this.prisma.advertiser.update({
      where: { id },
      data: b,
      include: { _count: { select: { campaigns: true } } },
    });
    return advertiserView(a, a._count.campaigns);
  }

  // ---------------------------------------------------------------- kampaniyalar

  /** `useResource('ads')` — adCampaignSchema ko'rinishi, statistika xom kuzatuv jadvallaridan. */
  @Get('ads')
  async campaigns(): Promise<AdCampaignRow[]> {
    const rows = await this.prisma.adCampaign.findMany({
      where: { deletedAt: null },
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      take: 200,
      include: {
        advertiser: true,
        creatives: { where: { deletedAt: null }, select: { format: true } },
      },
    });
    const stats = await this.campaignTotals(
      rows.map((r) => r.id),
      rows.reduce<Date | null>(
        (m, r) => (r.startsAt && (!m || r.startsAt < m) ? r.startsAt : m),
        null,
      ),
    );
    return rows.map((r) => this.campaignView(r, stats.get(r.id)));
  }

  @Audit('ad_campaign.create', { entityType: 'ad_campaign' })
  @Post('ads')
  @ApiZodBody(adCampaignUpsertSchema)
  async createCampaign(
    @ZodBody(adCampaignUpsertSchema) b: z.infer<typeof adCampaignUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<AdCampaignRow> {
    const advertiserId = await this.resolveAdvertiser(b.advertiserId ?? null, b.advertiser);
    const c = await this.prisma.adCampaign.create({
      data: { ...this.campaignData(b), advertiserId, createdById: user.id },
      include: { advertiser: true, creatives: true },
    });
    return this.campaignView(c, undefined);
  }

  @Audit('ad_campaign.update', { entityType: 'ad_campaign', entityIdParam: 'id' })
  @Patch('ads/:id')
  @ApiZodBody(campaignPatchSchema)
  async updateCampaign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(campaignPatchSchema) b: z.infer<typeof campaignPatchSchema>,
  ): Promise<AdCampaignRow> {
    const cur = await this.prisma.adCampaign.findFirst({ where: { id, deletedAt: null } });
    if (!cur) throw Errors.notFound('Kampaniya topilmadi');
    const starts = b.startsAt ? new Date(b.startsAt) : cur.startsAt;
    const ends = b.endsAt ? new Date(b.endsAt) : cur.endsAt;
    if (starts && ends && ends <= starts)
      throw Errors.badRequest('VALIDATION_ERROR', 'endsAt > startsAt', { path: ['endsAt'] });
    if (b.targeting && b.targeting.ageMax < b.targeting.ageMin)
      throw Errors.badRequest('VALIDATION_ERROR', 'ageMax >= ageMin');
    if (b.status === 'active') {
      const approved = await this.prisma.adCreative.count({
        where: { campaignId: id, deletedAt: null, status: 'approved' },
      });
      if (!approved)
        throw Errors.conflict(
          'NO_APPROVED_CREATIVE',
          'Faollashtirish uchun kamida bitta tasdiqlangan kreativ kerak',
        );
    }
    const advertiserId =
      b.advertiserId !== undefined || b.advertiser
        ? await this.resolveAdvertiser(b.advertiserId ?? null, b.advertiser)
        : undefined;
    const meta = {
      ...((cur.metadata as CampaignMeta | null) ?? {}),
      ...(b.type ? { type: b.type } : {}),
      ...(b.clickUrl ? { clickUrl: b.clickUrl } : {}),
    };
    const freq = {
      ...((cur.frequencyCap as FrequencyCap | null) ?? {}),
      ...(b.frequencyEveryNTracks ? { everyNTracks: b.frequencyEveryNTracks } : {}),
      ...(b.perUserDailyCap !== undefined ? { perUserPerDay: b.perUserDailyCap } : {}),
    };
    const c = await this.prisma.adCampaign.update({
      where: { id },
      data: {
        ...(b.name ? { name: b.name } : {}),
        ...(advertiserId !== undefined ? { advertiserId } : {}),
        ...(b.status ? { status: toDbStatus[b.status] } : {}),
        ...(b.startsAt ? { startsAt: starts } : {}),
        ...(b.endsAt ? { endsAt: ends } : {}),
        ...(b.targeting ? { targeting: b.targeting as Prisma.InputJsonValue } : {}),
        ...(b.dailyCap !== undefined ? { dailyImpressionCap: b.dailyCap } : {}),
        ...(b.budgetUzs !== undefined
          ? { budgetMinor: b.budgetUzs === null ? null : BigInt(b.budgetUzs) * 100n }
          : {}),
        ...(b.priority !== undefined ? { priority: b.priority } : {}),
        metadata: meta as Prisma.InputJsonValue,
        frequencyCap: freq as Prisma.InputJsonValue,
      },
      include: {
        advertiser: true,
        creatives: { where: { deletedAt: null }, select: { format: true } },
      },
    });
    const stats = await this.campaignTotals([id], c.startsAt);
    return this.campaignView(c, stats.get(id));
  }

  @Audit('ad_campaign.archive', { entityType: 'ad_campaign', entityIdParam: 'id' })
  @Delete('ads/:id')
  @HttpCode(204)
  async archiveCampaign(@Param('id', new ParseUUIDPipe()) id: string) {
    const r = await this.prisma.adCampaign.updateMany({
      where: { id, deletedAt: null },
      data: { status: 'archived', deletedAt: new Date() },
    });
    if (!r.count) throw Errors.notFound('Kampaniya topilmadi');
  }

  @Get('ads/:id/stats')
  @ApiZodQuery(statsQuery)
  async stats(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(statsQuery) q: z.infer<typeof statsQuery>,
  ): Promise<AdStats> {
    const c = await this.prisma.adCampaign.findFirst({
      where: { id, deletedAt: null },
      include: { creatives: { select: { id: true, name: true, format: true } } },
    });
    if (!c) throw Errors.notFound('Kampaniya topilmadi');
    const since = new Date(Date.now() - q.days * 86400_000);
    const [imp] = await this.prisma.$queryRaw<
      Array<{ n: bigint; completed: bigint; skipped: bigint; users: bigint }>
    >`
      SELECT count(*) AS n, count(*) FILTER (WHERE completed) AS completed, count(*) FILTER (WHERE skipped) AS skipped, count(DISTINCT user_id) AS users
      FROM ad_impressions WHERE campaign_id = ${id}::uuid AND occurred_at >= ${since}`;
    const [clk] = await this.prisma.$queryRaw<
      Array<{ n: bigint }>
    >`SELECT count(*) AS n FROM ad_clicks WHERE campaign_id = ${id}::uuid AND occurred_at >= ${since}`;
    const series = await this.prisma.$queryRaw<Array<{ d: Date; imp: bigint; clk: bigint }>>`
      WITH i AS (SELECT (occurred_at AT TIME ZONE 'Asia/Tashkent')::date AS d, count(*) AS n FROM ad_impressions WHERE campaign_id = ${id}::uuid AND occurred_at >= ${since} GROUP BY 1),
           c AS (SELECT (occurred_at AT TIME ZONE 'Asia/Tashkent')::date AS d, count(*) AS n FROM ad_clicks WHERE campaign_id = ${id}::uuid AND occurred_at >= ${since} GROUP BY 1)
      SELECT COALESCE(i.d, c.d) AS d, COALESCE(i.n, 0) AS imp, COALESCE(c.n, 0) AS clk FROM i FULL JOIN c ON c.d = i.d ORDER BY 1`;
    const byCreative = await this.prisma.$queryRaw<
      Array<{ creative_id: string; imp: bigint; clk: bigint; completed: bigint; skipped: bigint }>
    >`
      SELECT x.creative_id::text, sum(x.imp)::bigint AS imp, sum(x.clk)::bigint AS clk, sum(x.completed)::bigint AS completed, sum(x.skipped)::bigint AS skipped FROM (
        SELECT creative_id, count(*) AS imp, 0::bigint AS clk, count(*) FILTER (WHERE completed) AS completed, count(*) FILTER (WHERE skipped) AS skipped
          FROM ad_impressions WHERE campaign_id = ${id}::uuid AND occurred_at >= ${since} GROUP BY 1
        UNION ALL SELECT creative_id, 0, count(*), 0, 0 FROM ad_clicks WHERE campaign_id = ${id}::uuid AND occurred_at >= ${since} GROUP BY 1
      ) x GROUP BY 1 ORDER BY 2 DESC`;
    const names = new Map(c.creatives.map((cr) => [cr.id, cr.name]));
    const formats = new Map(c.creatives.map((cr) => [cr.id, cr.format]));
    const impressions = Number(imp?.n ?? 0n);
    const clicks = Number(clk?.n ?? 0n);
    return {
      campaignId: id,
      impressions,
      clicks,
      completed: Number(imp?.completed ?? 0n),
      skipped: Number(imp?.skipped ?? 0n),
      uniqueUsers: Number(imp?.users ?? 0n),
      ctr: impressions ? clicks / impressions : 0,
      completionRate: impressions ? Number(imp?.completed ?? 0n) / impressions : 0,
      series: series.map((r) => ({
        date: r.d.toISOString().slice(0, 10),
        impressions: Number(r.imp),
        clicks: Number(r.clk),
      })),
      byCreative: byCreative.map((r) => ({
        creativeId: r.creative_id,
        name: names.get(r.creative_id) ?? r.creative_id,
        format: formats.get(r.creative_id),
        impressions: Number(r.imp),
        clicks: Number(r.clk),
        completed: Number(r.completed),
        skipped: Number(r.skipped),
      })),
    };
  }

  // ---------------------------------------------------------------- kreativlar

  @Get('ads/:id/creatives')
  async creatives(@Param('id', new ParseUUIDPipe()) id: string): Promise<AdCreativeView[]> {
    await this.mustCampaign(id);
    const rows = await this.prisma.adCreative.findMany({
      where: { campaignId: id, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: { asset: { select: ASSET_SELECT } },
    });
    return rows.map((r) => creativeView(r, r.asset));
  }

  @Audit('ad_creative.create', { entityType: 'ad_campaign', entityIdParam: 'id' })
  @Post('ads/:id/creatives')
  @ApiZodBody(adCreativeUpsertSchema)
  async createCreative(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(adCreativeUpsertSchema) b: z.infer<typeof adCreativeUpsertSchema>,
  ): Promise<AdCreativeView> {
    await this.mustCampaign(id);
    assertPlacements(b.format, b.placements);
    if (b.assetId) await this.mustAsset(b.assetId, b.format);
    if (b.status === 'approved') await this.mustUploadedAsset(b.assetId ?? null, b.format);
    const cr = await this.prisma.adCreative.create({
      data: { campaignId: id, ...creativeData(b) },
      include: { asset: { select: ASSET_SELECT } },
    });
    return creativeView(cr, cr.asset);
  }

  @Audit('ad_creative.update', { entityType: 'ad_creative', entityIdParam: 'cid' })
  @Patch('ads/creatives/:cid')
  @ApiZodBody(creativePatchSchema)
  async updateCreative(
    @Param('cid', new ParseUUIDPipe()) cid: string,
    @ZodBody(creativePatchSchema) b: z.infer<typeof creativePatchSchema>,
  ): Promise<AdCreativeView> {
    const cur = await this.prisma.adCreative.findFirst({ where: { id: cid, deletedAt: null } });
    if (!cur) throw Errors.notFound('Kreativ topilmadi');
    const format = b.format ?? cur.format;
    if (b.format !== undefined || b.placements !== undefined)
      assertPlacements(format, b.placements ?? cur.placements);
    if (b.assetId) await this.mustAsset(b.assetId, format);
    // Tasdiqlangan kreativ doim yuklangan faylga ega bo'lishi shart (faylsiz reklama tinglovchiga bo'sh chiqardi).
    const nextStatus = b.status ?? cur.status;
    if (nextStatus === 'approved' && (b.status === 'approved' || b.assetId !== undefined))
      await this.mustUploadedAsset(
        b.assetId !== undefined ? (b.assetId ?? null) : cur.assetId,
        format,
      );
    // Yangi video fayl — HLS qayta tayyorlanadi: tasdiq bekor qilinadi (moderatsiyaga qaytadi).
    const data = creativeData(b);
    if (
      format === 'video' &&
      b.assetId !== undefined &&
      b.assetId !== cur.assetId &&
      b.status === undefined &&
      cur.status === 'approved'
    )
      data.status = 'in_review';
    const cr = await this.prisma.adCreative.update({
      where: { id: cid },
      data,
      include: { asset: { select: ASSET_SELECT } },
    });
    return creativeView(cr, cr.asset);
  }

  @Audit('ad_creative.archive', { entityType: 'ad_creative', entityIdParam: 'cid' })
  @Delete('ads/creatives/:cid')
  @HttpCode(204)
  async deleteCreative(@Param('cid', new ParseUUIDPipe()) cid: string) {
    const r = await this.prisma.adCreative.updateMany({
      where: { id: cid, deletedAt: null },
      data: { status: 'archived', deletedAt: new Date() },
    });
    if (!r.count) throw Errors.notFound('Kreativ topilmadi');
  }

  /** Kreativ fayli uchun presigned PUT (media_assets, usage=ad_creative); keyin POST /media/uploads/:id/complete. */
  @Post('ads/creatives/upload')
  @ApiZodBody(adCreativeUploadSchema)
  async upload(
    @ZodBody(adCreativeUploadSchema) b: z.infer<typeof adCreativeUploadSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    // Video kreativ (W34): MP4 → worker HLS'ga aylantiradi; hajm chegarasi sozlamadan.
    if (b.contentType.toLowerCase().startsWith('video/')) {
      const maxMb = await this.settings.get('video_ad_max_upload_mb');
      if (b.sizeBytes > maxMb * 1024 * 1024)
        throw Errors.badRequest('CREATIVE_VIDEO_TOO_LARGE', 'Video fayl hajmi juda katta', {
          maxBytes: maxMb * 1024 * 1024,
        });
    }
    const ticket = await this.media.createUpload(user, {
      usage: 'ad_creative',
      filename: b.filename,
      contentType: b.contentType,
      sizeBytes: b.sizeBytes,
    } as never);
    const ct = b.contentType.toLowerCase();
    if (ct.startsWith('audio/') || ct.startsWith('video/')) {
      await this.prisma.mediaAsset.update({
        where: { id: ticket.assetId },
        data: { kind: ct.startsWith('audio/') ? 'audio_original' : 'video_original' },
      });
    }
    return ticket;
  }

  // ---------------------------------------------------------------- yordamchilar

  private async mustCampaign(id: string) {
    const c = await this.prisma.adCampaign.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!c) throw Errors.notFound('Kampaniya topilmadi');
  }

  private async mustAsset(id: string, format?: AdCreative['format']) {
    const a = await this.prisma.mediaAsset.findFirst({
      where: { id, usage: 'ad_creative', deletedAt: null },
      select: { id: true, kind: true },
    });
    if (!a) throw Errors.badRequest('ASSET_INVALID', 'Fayl topilmadi yoki reklama kreativi emas');
    if (format === 'video' && a.kind !== 'video_original')
      throw Errors.badRequest('ASSET_INVALID', 'Video kreativ uchun video fayl (MP4) kerak');
  }

  /**
   * Tasdiqlash uchun: kreativ fayli yuklangan (storage'da tekshirilgan) bo'lishi shart. Video kreativ — worker HLS'ga
   * aylantirib bo'lgan (`ready` + `hlsMaster`) bo'lishi shart: aks holda tinglovchiga bo'sh pre-roll chiqardi.
   */
  private async mustUploadedAsset(id: string | null, format?: AdCreative['format']) {
    const a = id
      ? await this.prisma.mediaAsset.findFirst({
          where: {
            id,
            usage: 'ad_creative',
            deletedAt: null,
            status: { in: ['uploaded', 'processing', 'ready'] },
          },
          select: { id: true, status: true, metadata: true },
        })
      : null;
    if (!a)
      throw Errors.conflict(
        'CREATIVE_ASSET_REQUIRED',
        "Tasdiqlash uchun kreativ fayli yuklangan bo'lishi kerak",
      );
    if (
      format === 'video' &&
      (a.status !== 'ready' || !(a.metadata as { hlsMaster?: string } | null)?.hlsMaster)
    ) {
      throw Errors.conflict(
        'CREATIVE_VIDEO_NOT_READY',
        "Video hali qayta ishlanmoqda — tayyor bo'lgach tasdiqlang",
      );
    }
  }

  private async resolveAdvertiser(id: string | null, name?: string): Promise<string | null> {
    if (id) {
      const a = await this.prisma.advertiser.findFirst({
        where: { id, deletedAt: null },
        select: { id: true },
      });
      if (!a) throw Errors.badRequest('ADVERTISER_NOT_FOUND', 'Reklama beruvchi topilmadi');
      return a.id;
    }
    if (!name) return null;
    const found = await this.prisma.advertiser.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, deletedAt: null },
      select: { id: true },
    });
    if (found) return found.id;
    return (await this.prisma.advertiser.create({ data: { name, status: 'active' } })).id;
  }

  private campaignData(b: z.infer<typeof adCampaignUpsertSchema>) {
    return {
      name: b.name,
      status: toDbStatus[b.status],
      startsAt: new Date(b.startsAt),
      endsAt: new Date(b.endsAt),
      targeting: b.targeting as Prisma.InputJsonValue,
      frequencyCap: {
        everyNTracks: b.frequencyEveryNTracks,
        perUserPerDay: b.perUserDailyCap ?? null,
      } as Prisma.InputJsonValue,
      dailyImpressionCap: b.dailyCap,
      budgetMinor: b.budgetUzs != null ? BigInt(b.budgetUzs) * 100n : null,
      priority: b.priority,
      metadata: { type: b.type, clickUrl: b.clickUrl } as Prisma.InputJsonValue,
    };
  }

  private async campaignTotals(
    ids: string[],
    since: Date | null,
  ): Promise<Map<string, { impressions: number; clicks: number; completed: number }>> {
    const out = new Map<string, { impressions: number; clicks: number; completed: number }>();
    if (!ids.length) return out;
    const from = since ?? new Date(Date.now() - 365 * 86400_000);
    const rows = await this.prisma.$queryRaw<
      Array<{ campaign_id: string; imp: bigint; completed: bigint; clk: bigint }>
    >`
      SELECT x.campaign_id::text, sum(x.imp)::bigint AS imp, sum(x.completed)::bigint AS completed, sum(x.clk)::bigint AS clk FROM (
        SELECT campaign_id, count(*) AS imp, count(*) FILTER (WHERE completed) AS completed, 0::bigint AS clk
          FROM ad_impressions WHERE campaign_id = ANY(${ids}::uuid[]) AND occurred_at >= ${from} GROUP BY 1
        UNION ALL
        SELECT campaign_id, 0, 0, count(*) FROM ad_clicks WHERE campaign_id = ANY(${ids}::uuid[]) AND occurred_at >= ${from} GROUP BY 1
      ) x GROUP BY 1`;
    for (const r of rows)
      out.set(r.campaign_id, {
        impressions: Number(r.imp),
        clicks: Number(r.clk),
        completed: Number(r.completed),
      });
    return out;
  }

  private campaignView(
    c: AdCampaign & { advertiser: Advertiser | null; creatives: Array<Pick<AdCreative, 'format'>> },
    stats?: { impressions: number; clicks: number; completed: number },
  ): AdCampaignRow {
    const meta = (c.metadata as CampaignMeta | null) ?? {};
    const freq = (c.frequencyCap as FrequencyCap | null) ?? {};
    const t = (c.targeting as Partial<AdCampaignRow['targeting']> | null) ?? {};
    const now = Date.now();
    let status: UiStatus =
      c.status === 'active'
        ? 'active'
        : c.status === 'paused'
          ? 'paused'
          : c.status === 'scheduled'
            ? 'scheduled'
            : ['completed', 'archived', 'rejected'].includes(c.status)
              ? 'ended'
              : 'draft';
    if ((status === 'active' || status === 'scheduled') && c.endsAt && c.endsAt.getTime() < now)
      status = 'ended';
    const firstFormat = c.creatives[0]?.format;
    return {
      id: c.id,
      name: c.name,
      advertiser: c.advertiser?.name ?? '—',
      type: meta.type ?? (firstFormat === 'audio' || !firstFormat ? 'banner' : firstFormat),
      status,
      startsAt: (c.startsAt ?? c.createdAt).toISOString(),
      endsAt: (c.endsAt ?? c.createdAt).toISOString(),
      targeting: {
        languages: t.languages ?? [],
        cities: t.cities ?? [],
        ageMin: t.ageMin ?? 13,
        ageMax: t.ageMax ?? 99,
        devices: t.devices ?? [],
      },
      frequencyEveryNTracks: freq.everyNTracks ?? 3,
      dailyCap: c.dailyImpressionCap,
      clickUrl: meta.clickUrl ?? 'https://zornavo.com',
      stats: stats ?? { impressions: 0, clicks: 0, completed: 0 },
    };
  }
}

function advertiserView(a: Advertiser, campaigns: number): AdvertiserView {
  return {
    id: a.id,
    name: a.name,
    legalName: a.legalName,
    taxId: a.taxId,
    contactEmail: a.contactEmail,
    contactPhone: a.contactPhone,
    status: a.status === 'active' ? 'active' : a.status === 'pending' ? 'pending' : 'suspended',
    campaigns,
    createdAt: a.createdAt.toISOString(),
  };
}

function creativeData(b: Partial<z.infer<typeof adCreativeUpsertSchema>>) {
  const d: Record<string, unknown> = {};
  for (const k of [
    'name',
    'format',
    'placements',
    'title',
    'body',
    'clickUrl',
    'assetId',
    'durationMs',
    'skippableAfterMs',
    'locale',
    'weight',
    'status',
  ] as const) {
    if (b[k] !== undefined) d[k] = b[k];
  }
  return d as Omit<Prisma.AdCreativeUncheckedCreateInput, 'campaignId'>;
}

const ASSET_SELECT = { status: true, errorMessage: true } satisfies Prisma.MediaAssetSelect;

function assertPlacements(format: AdCreative['format'], placements: readonly string[]) {
  if (!adCreativePlacementsValid(format, placements)) {
    throw Errors.badRequest(
      'VALIDATION_ERROR',
      'Video kreativ faqat "video oldidan" joylashuvida bo\'ladi',
      { path: ['placements'] },
    );
  }
}

function creativeView(
  c: AdCreative,
  asset?: Pick<MediaAsset, 'status' | 'errorMessage'> | null,
): AdCreativeView {
  return {
    id: c.id,
    campaignId: c.campaignId,
    name: c.name,
    format: c.format,
    placements: c.placements,
    status: c.status,
    title: c.title,
    body: c.body,
    clickUrl: c.clickUrl,
    assetId: c.assetId,
    durationMs: c.durationMs,
    skippableAfterMs: c.skippableAfterMs,
    locale: c.locale,
    weight: c.weight,
    assetStatus: asset?.status ?? null,
    assetError:
      asset?.status === 'failed'
        ? (asset.errorMessage ?? 'FAILED').split(':')[0].slice(0, 64)
        : null,
  };
}
