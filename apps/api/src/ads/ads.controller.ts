import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  adClickSchema,
  adEventResultSchema,
  adEventSchema,
  adImpressionSchema,
  adNextQuerySchema,
  adNextResultSchema,
  adTrackResultSchema,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { CurrentUser } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { requestCountry } from '../common/http/country';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { AppConfig } from '../config/app-config.service';
import { AdsService, type AdClientCtx } from './ads.service';

@ApiTags('ads')
@ApiBearerAuth()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller('ads')
export class AdsController {
  constructor(
    private readonly ads: AdsService,
    private readonly config: AppConfig,
  ) {}

  ctx(req: FastifyRequest): AdClientCtx {
    return {
      country: requestCountry(req, this.config.get('TRUST_PROXY')),
      deviceInstallId: requestMeta(req).deviceInstallId,
    };
  }

  @Get('next')
  @ApiZodQuery(adNextQuerySchema)
  @ApiZodResponse(adNextResultSchema)
  next(
    @CurrentUser() user: AuthUser,
    @ZodQuery(adNextQuerySchema) q: z.infer<typeof adNextQuerySchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.ads.next(user.id, q.placement, this.ctx(req));
  }

  @Post('impressions')
  @ApiZodBody(adImpressionSchema)
  @ApiZodResponse(adTrackResultSchema)
  impression(
    @CurrentUser() user: AuthUser,
    @ZodBody(adImpressionSchema) body: z.infer<typeof adImpressionSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.ads.impression(user.id, body, this.ctx(req));
  }

  /** Video/audio reklama yakunlandi yoki o'tkazib yuborildi (ko'rsatishdan keyin, token bo'yicha bir marta). */
  @Post('events')
  @HttpCode(200)
  @ApiZodBody(adEventSchema)
  @ApiZodResponse(adEventResultSchema)
  event(
    @CurrentUser() user: AuthUser,
    @ZodBody(adEventSchema) body: z.infer<typeof adEventSchema>,
  ) {
    return this.ads.event(user.id, body);
  }

  @Post('clicks')
  @ApiZodBody(adClickSchema)
  @ApiZodResponse(adTrackResultSchema)
  click(
    @CurrentUser() user: AuthUser,
    @ZodBody(adClickSchema) body: z.infer<typeof adClickSchema>,
  ) {
    return this.ads.click(user.id, body.token);
  }
}
