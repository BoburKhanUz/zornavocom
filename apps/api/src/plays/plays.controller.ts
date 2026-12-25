import { Controller, Delete, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  listQuerySchema,
  pagedHistorySchema,
  playBatchSchema,
  playIngestResultSchema,
  type ListQuery,
  type PlayBatch,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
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
import { PlaysService } from './plays.service';

@ApiTags('plays')
@ApiBearerAuth()
@Controller()
export class PlaysController {
  constructor(
    private readonly plays: PlaysService,
    private readonly config: AppConfig,
  ) {}

  /** Tinglash hodisasi(lari). Offline sinxronlash: `{ events: [...] }` (≤ 200), `clientEventId` bilan idempotent. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('plays')
  @ApiZodBody(playBatchSchema)
  @ApiZodResponse(playIngestResultSchema)
  ingest(
    @CurrentUser() user: AuthUser,
    @ZodBody(playBatchSchema) body: PlayBatch,
    @Req() req: FastifyRequest,
  ) {
    return this.plays.ingest(user, body, {
      ...requestMeta(req),
      countryCode: requestCountry(req, this.config.get('TRUST_PROXY')),
    });
  }

  @Get('me/history')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedHistorySchema)
  history(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.plays.history(user.id, q);
  }

  /** Tarixni tozalash: `users.history_cleared_at = now()` (hodisalar royalti uchun saqlanadi). */
  @Delete('me/history')
  clear(@CurrentUser() user: AuthUser) {
    return this.plays.clearHistory(user.id);
  }
}
