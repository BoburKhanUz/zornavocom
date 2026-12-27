import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  collectionDetailSchema,
  radioBatchSchema,
  radioNextQuerySchema,
  recommendationsSchema,
  startRadioSchema,
  type StartRadio,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { CurrentUser, RequirePermission } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import { NeighboursStore } from './neighbours.store';
import { RadioService } from './radio.service';
import { RecommendationsService } from './recommendations.service';

const recomputeBody = z
  .object({ days: z.number().int().min(1).max(365).optional() })
  .nullish()
  .transform((v) => ({ days: v?.days }));

/** Shaxsiy tavsiyalar va radio — faqat kirgan foydalanuvchi (global JWT guard), ma'lumot faqat o'ziniki. */
@ApiTags('recommendations')
@ApiBearerAuth()
@Controller()
export class RecommendationsController {
  constructor(
    private readonly recs: RecommendationsService,
    private readonly radio: RadioService,
    private readonly read: CatalogReadService,
    private readonly neighbours: NeighboursStore,
  ) {}

  @Get('me/recommendations')
  @ApiZodResponse(recommendationsSchema)
  async recommendations(@Req() req: FastifyRequest, @CurrentUser() user: AuthUser) {
    return this.recs.recommendations(await this.read.viewer(req, user));
  }

  @Get('me/discover-weekly')
  @ApiZodResponse(collectionDetailSchema)
  async discoverWeekly(@Req() req: FastifyRequest, @CurrentUser() user: AuthUser) {
    const viewer = await this.read.viewer(req, user);
    return this.recs.discoverWeekly({ ...viewer, userId: user.id });
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('radio')
  @HttpCode(200)
  @ApiZodBody(startRadioSchema)
  @ApiZodResponse(radioBatchSchema)
  async startRadio(
    @ZodBody(startRadioSchema) body: StartRadio,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return this.radio.start(body, { ...viewer, userId: user.id });
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('radio/:sessionId/next')
  @ApiZodQuery(radioNextQuerySchema)
  @ApiZodResponse(radioBatchSchema)
  async nextRadio(
    @Param('sessionId') sessionId: string,
    @ZodQuery(radioNextQuerySchema) q: z.infer<typeof radioNextQuerySchema>,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return this.radio.next(sessionId, q.limit, { ...viewer, userId: user.id });
  }

  /** Admin: qo'shnilarni darhol qayta hisoblash (odatda worker har kecha bajaradi). */
  @RequirePermission('ops.manage')
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @Audit('recommendations.recompute', { entityType: 'recommendations' })
  @Post('admin/recommendations/recompute')
  @HttpCode(200)
  recompute(@ZodBody(recomputeBody) body: { days?: number }) {
    return this.neighbours.compute(body.days);
  }
}
