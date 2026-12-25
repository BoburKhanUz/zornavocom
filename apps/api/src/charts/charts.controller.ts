import { Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  CHART_PERIODS,
  chartListSchema,
  chartQuerySchema,
  chartSchema,
  discoveryIsoDateSchema,
  type ChartQuery,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { CurrentUser, Public, RequirePermission } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import { sendCached } from '../discovery/common/http-cache';
import { ChartsService } from './charts.service';

const periodParam = z.enum(CHART_PERIODS);
const rebuildBody = z.object({
  period: z.enum(CHART_PERIODS),
  date: discoveryIsoDateSchema.optional(),
});

@ApiTags('charts')
@Controller()
export class ChartsController {
  constructor(
    private readonly charts: ChartsService,
    private readonly read: CatalogReadService,
  ) {}

  @Public()
  @Get('charts')
  @ApiZodResponse(chartListSchema)
  async list(
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.charts.list(viewer), {
      maxAge: 300,
      sMaxAge: 900,
      staleWhileRevalidate: 3600,
      personalised: Boolean(user),
    });
  }

  /** `GET /charts/weekly?type=tracks|albums|artists&genre=&country=&date=` */
  @Public()
  @Get('charts/:period')
  @ApiZodQuery(chartQuerySchema)
  @ApiZodResponse(chartSchema)
  async get(
    @Param('period', new ZodValidationPipe(periodParam)) period: z.infer<typeof periodParam>,
    @ZodQuery(chartQuerySchema) q: ChartQuery,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.charts.get(period, q, viewer), {
      maxAge: 300,
      sMaxAge: 900,
      staleWhileRevalidate: 3600,
      personalised: Boolean(user),
    });
  }

  /** Admin: chartni qo'lda qayta qurish (odatda worker rejali ishga tushiradi). */
  @ApiBearerAuth()
  @RequirePermission('editorial.manage')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Audit('charts.rebuild', { entityType: 'chart' })
  @Post('admin/charts/rebuild')
  @HttpCode(200)
  @ApiZodBody(rebuildBody)
  rebuild(@ZodBody(rebuildBody) body: z.infer<typeof rebuildBody>) {
    return this.charts.build(body.period, body.date);
  }
}
