import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  balanceSchema,
  commentModerationSchema,
  commentReplySchema,
  itemStatsSchema,
  labelArtistRevenueQuerySchema,
  labelArtistRevenueSchema,
  type LabelArtistRevenueQuery,
  payoutAccountSchema,
  payoutAccountUpdateSchema,
  payoutRequestCreateSchema,
  payoutRequestInfoSchema,
  revenueQuerySchema,
  revenueStatementDetailSchema,
  STATS_RANGES,
  statsOverviewSchema,
  statsQuerySchema,
  studioCommentsPageSchema,
  studioCommentsQuerySchema,
  studioFanCommentSchema,
  studioPlatformShareSchema,
  studioRevenueStatementSchema,
  type StatsQuery,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, StepUp } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformShareService } from '../../royalty/platform-share.service';
import { StudioCommentsService } from '../comments/studio-comments.service';
import { StudioMfaGuard } from '../common/studio-mfa.guard';
import { StudioScopeService } from '../common/studio-scope.service';
import { StudioStatsService } from '../stats/studio-stats.service';
import { StudioRevenueService, type Holder } from './studio-revenue.service';

const uuidPipe = () => new ParseUUIDPipe();
const labelStatsQuery = statsQuerySchema.extend({
  labelId: z.string().uuid().optional(),
  artistId: z.string().uuid().optional(),
});
const artistStatsQuery = statsQuerySchema.extend({ artistId: z.string().uuid().optional() });
const itemQuery = z.object({ range: z.enum(STATS_RANGES).default('28d') });
const holderQuery = z.object({
  mode: z.enum(['artist', 'label']).optional(),
  artistId: z.string().uuid().optional(),
  labelId: z.string().uuid().optional(),
});
type HolderQuery = z.infer<typeof holderQuery>;
const commentsQuery = studioCommentsQuerySchema.extend({ artistId: z.string().uuid().optional() });
const artistOnly = z.object({ artistId: z.string().uuid().optional() });
type RevenueQuery = z.infer<typeof revenueQuerySchema>;

/**
 * Statistika, daromad, to'lovlar va fan izohlari. Ruxsat: artist — view_stats/view_revenue (leybl a'zolari
 * artist daromadini ko'rmaydi); leybl — o'z kontenti; pul harakati (rekvizit, so'rov) — egasi + step-up.
 */
@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio')
export class StudioInsightsController {
  constructor(
    private readonly stats: StudioStatsService,
    private readonly revenue: StudioRevenueService,
    private readonly comments: StudioCommentsService,
    private readonly scope: StudioScopeService,
    private readonly prisma: PrismaService,
    private readonly shares: PlatformShareService,
  ) {}

  // ---------- Statistika ----------

  private async artistOverview(user: AuthUser, q: z.infer<typeof artistStatsQuery>) {
    const artistId = await this.scope.artistId(user, q.artistId, 'view_stats');
    const trackIds = await this.stats.artistTrackIds(user, artistId, q.publisher);
    return this.stats.overview(trackIds, [artistId], q as StatsQuery);
  }

  private async labelOverview(user: AuthUser, q: z.infer<typeof labelStatsQuery>) {
    const labelId = await this.scope.labelId(user, q.labelId, 'viewer');
    if (
      q.artistId &&
      !(await this.prisma.labelArtist.count({ where: { labelId, artistId: q.artistId } }))
    )
      throw Errors.notFound('Artist topilmadi');
    const trackIds = await this.stats.labelTrackIds(labelId, q.artistId);
    const roster = await this.prisma.labelArtist.findMany({
      where: { labelId, status: 'active', ...(q.artistId ? { artistId: q.artistId } : {}) },
      select: { artistId: true },
    });
    return this.stats.overview(
      trackIds,
      [...new Set(roster.map((r) => r.artistId))],
      q as StatsQuery,
    );
  }

  @Get('artist/stats')
  @ApiZodResponse(statsOverviewSchema)
  artistStats(
    @CurrentUser() user: AuthUser,
    @ZodQuery(artistStatsQuery) q: z.infer<typeof artistStatsQuery>,
  ) {
    return this.artistOverview(user, q);
  }

  @Get('label/stats')
  @ApiZodResponse(statsOverviewSchema)
  labelStats(
    @CurrentUser() user: AuthUser,
    @ZodQuery(labelStatsQuery) q: z.infer<typeof labelStatsQuery>,
  ) {
    return this.labelOverview(user, q);
  }

  @Get('artist/stats/csv')
  async artistStatsCsv(
    @CurrentUser() user: AuthUser,
    @ZodQuery(artistStatsQuery) q: z.infer<typeof artistStatsQuery>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const o = await this.artistOverview(user, q);
    return this.sendCsv(reply, `zornavo-stats-${q.range}.csv`, this.stats.toCsv(o));
  }

  @Get('label/stats/csv')
  async labelStatsCsv(
    @CurrentUser() user: AuthUser,
    @ZodQuery(labelStatsQuery) q: z.infer<typeof labelStatsQuery>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const o = await this.labelOverview(user, q);
    return this.sendCsv(reply, `zornavo-label-stats-${q.range}.csv`, this.stats.toCsv(o));
  }

  @Get('tracks/:id/stats')
  @ApiZodResponse(itemStatsSchema)
  trackStats(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodQuery(itemQuery) q: z.infer<typeof itemQuery>,
  ) {
    return this.stats.item(user, 'track', id, q.range);
  }

  @Get('releases/:id/stats')
  @ApiZodResponse(itemStatsSchema)
  releaseStats(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodQuery(itemQuery) q: z.infer<typeof itemQuery>,
  ) {
    return this.stats.item(user, 'album', id, q.range);
  }

  private sendCsv(reply: FastifyReply, filename: string, body: string) {
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header(
      'content-disposition',
      `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
    );
    reply.header('cache-control', 'no-store');
    return body;
  }

  // ---------- Daromad ----------

  private async readHolder(
    user: AuthUser,
    mode: 'artist' | 'label',
    q: { artistId?: string; labelId?: string },
  ): Promise<Holder> {
    if (mode === 'artist')
      return { type: 'artist', id: await this.scope.artistId(user, q.artistId, 'view_revenue') };
    return { type: 'label', id: await this.scope.labelId(user, q.labelId, 'viewer') };
  }

  /** Pul harakati: artist egasi (manage_members) yoki leybl egasi. */
  private async moneyHolder(user: AuthUser, q: HolderQuery, write: boolean): Promise<Holder> {
    let mode = q.mode ?? (q.labelId ? 'label' : q.artistId ? 'artist' : undefined);
    if (!mode)
      mode = (await this.prisma.artistMember.count({ where: { userId: user.id } }))
        ? 'artist'
        : 'label';
    if (mode === 'artist')
      return {
        type: 'artist',
        id: await this.scope.artistId(user, q.artistId, write ? 'manage_members' : 'view_revenue'),
      };
    return {
      type: 'label',
      id: await this.scope.labelId(user, q.labelId, write ? 'owner' : 'manager'),
    };
  }

  @Get('artist/revenue/statements')
  @ApiZodResponse(z.array(studioRevenueStatementSchema))
  async artistStatements(
    @CurrentUser() user: AuthUser,
    @ZodQuery(revenueQuerySchema) q: RevenueQuery,
  ) {
    return this.revenue.statements(await this.readHolder(user, 'artist', q), q.publisher, q.limit);
  }

  @Get('label/revenue/statements')
  @ApiZodResponse(z.array(studioRevenueStatementSchema))
  async labelStatements(
    @CurrentUser() user: AuthUser,
    @ZodQuery(revenueQuerySchema) q: RevenueQuery,
  ) {
    return this.revenue.statements(await this.readHolder(user, 'label', q), undefined, q.limit);
  }

  /** Platforma ulushi: hozirgi foiz va oldindan e'lon qilingan o'zgarishlar. */
  @Get(':mode/revenue/platform-share')
  @ApiZodResponse(studioPlatformShareSchema)
  async platformShare(
    @CurrentUser() user: AuthUser,
    @Param('mode') mode: string,
    @ZodQuery(revenueQuerySchema) q: RevenueQuery,
  ) {
    const holder = await this.readHolder(user, this.mode(mode), q);
    return this.shares.schedule(holder.type, holder.id);
  }

  /** Leybl daromadi san'atkorlar kesimida (gross, leybl ulushi, san'atkor ulushi; davr filtri). Leybl a'zolari (viewer+). */
  @Get('label/revenue/artists')
  @ApiZodResponse(labelArtistRevenueSchema)
  async labelArtistRevenue(
    @CurrentUser() user: AuthUser,
    @ZodQuery(labelArtistRevenueQuerySchema) q: LabelArtistRevenueQuery,
  ) {
    const holder = await this.readHolder(user, 'label', q);
    return this.revenue.labelArtistRevenue(holder.id, q);
  }

  @Get(':mode/revenue/statements/:id')
  @ApiZodResponse(revenueStatementDetailSchema)
  async statement(
    @CurrentUser() user: AuthUser,
    @Param('mode') mode: string,
    @Param('id', uuidPipe()) id: string,
    @ZodQuery(revenueQuerySchema) q: RevenueQuery,
  ) {
    return this.revenue.detail(await this.readHolder(user, this.mode(mode), q), id);
  }

  @Throttle({ default: { limit: 30, ttl: 600_000 } })
  @Get(':mode/revenue/statements/:id/csv')
  async statementCsv(
    @CurrentUser() user: AuthUser,
    @Param('mode') mode: string,
    @Param('id', uuidPipe()) id: string,
    @ZodQuery(revenueQuerySchema) q: RevenueQuery,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const r = await this.revenue.csv(
      await this.readHolder(user, this.mode(mode), q),
      id,
      user,
      req,
    );
    return this.sendCsv(reply, r.filename, r.body);
  }

  private mode(m: string): 'artist' | 'label' {
    if (m !== 'artist' && m !== 'label') throw Errors.notFound();
    return m;
  }

  @Get('payout/balance')
  @ApiZodResponse(balanceSchema)
  async balance(@CurrentUser() user: AuthUser, @ZodQuery(holderQuery) q: HolderQuery) {
    return this.revenue.balance(await this.moneyHolder(user, q, false));
  }

  @Get('payout/bank')
  @ApiZodResponse(payoutAccountSchema.nullable())
  async bank(@CurrentUser() user: AuthUser, @ZodQuery(holderQuery) q: HolderQuery) {
    return this.revenue.account(await this.moneyHolder(user, q, false));
  }

  @StepUp()
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Put('payout/bank')
  @ApiZodBody(payoutAccountUpdateSchema)
  @ApiZodResponse(payoutAccountSchema)
  async saveBank(
    @CurrentUser() user: AuthUser,
    @ZodQuery(holderQuery) q: HolderQuery,
    @ZodBody(payoutAccountUpdateSchema) body: z.infer<typeof payoutAccountUpdateSchema>,
    @Req() req: FastifyRequest,
  ) {
    const holder = await this.moneyHolder(user, q, true);
    return this.revenue.saveAccount(user, holder, body, req, () =>
      holder.type === 'artist'
        ? this.scope.artistId(user, holder.id, 'manage_members')
        : this.scope.labelId(user, holder.id, 'owner'),
    );
  }

  @Get('payout/requests')
  @ApiZodResponse(z.array(payoutRequestInfoSchema))
  async payoutRequests(@CurrentUser() user: AuthUser, @ZodQuery(holderQuery) q: HolderQuery) {
    return this.revenue.requests(await this.moneyHolder(user, q, false));
  }

  @StepUp()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('payout/requests')
  @HttpCode(201)
  @ApiZodBody(payoutRequestCreateSchema)
  @ApiZodResponse(payoutRequestInfoSchema)
  async requestPayout(
    @CurrentUser() user: AuthUser,
    @ZodQuery(holderQuery) q: HolderQuery,
    @ZodBody(payoutRequestCreateSchema) body: z.infer<typeof payoutRequestCreateSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.revenue.requestPayout(
      user,
      await this.moneyHolder(user, q, true),
      body.amountUzs,
      req,
    );
  }

  // ---------- Izohlar ----------

  private async commentArtist(user: AuthUser, artistId?: string) {
    return this.scope.artistId(user, artistId, 'view');
  }

  @Get('artist/comments')
  @ApiZodResponse(studioCommentsPageSchema)
  async listComments(
    @CurrentUser() user: AuthUser,
    @ZodQuery(commentsQuery) q: z.infer<typeof commentsQuery>,
  ) {
    return this.comments.list(user, await this.commentArtist(user, q.artistId), q);
  }

  @Throttle({ default: { limit: 60, ttl: 600_000 } })
  @Post('artist/comments/:id/reply')
  @HttpCode(200)
  @ApiZodBody(commentReplySchema)
  @ApiZodResponse(studioFanCommentSchema)
  async reply(
    @CurrentUser() user: AuthUser,
    @ZodQuery(artistOnly) q: z.infer<typeof artistOnly>,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(commentReplySchema) body: z.infer<typeof commentReplySchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.comments.reply(
      user,
      await this.commentArtist(user, q.artistId),
      id,
      body.body,
      req,
    );
  }

  @Post('artist/comments/:id/moderate')
  @HttpCode(200)
  @ApiZodBody(commentModerationSchema)
  @ApiZodResponse(studioFanCommentSchema)
  async moderate(
    @CurrentUser() user: AuthUser,
    @ZodQuery(artistOnly) q: z.infer<typeof artistOnly>,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(commentModerationSchema) body: z.infer<typeof commentModerationSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.comments.moderate(
      user,
      await this.commentArtist(user, q.artistId),
      id,
      body.action,
      req,
    );
  }
}
