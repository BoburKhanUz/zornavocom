import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  createDownloadSchema,
  downloadLicenseSchema,
  listQuerySchema,
  pagedDownloadsSchema,
  playerEntitlementsSchema,
  streamGrantSchema,
  streamQuerySchema,
  validateDownloadsResultSchema,
  validateDownloadsSchema,
  type CreateDownload,
  type ListQuery,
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
import { PlaybackService, type ClientContext } from './playback.service';

const uuid = new ParseUUIDPipe();

@ApiTags('player')
@ApiBearerAuth()
@Controller()
export class PlayerController {
  constructor(
    private readonly playback: PlaybackService,
    private readonly config: AppConfig,
  ) {}

  private ctx(req: FastifyRequest): ClientContext {
    const meta = requestMeta(req);
    return {
      country: requestCountry(req, this.config.get('TRUST_PROXY')),
      deviceInstallId: meta.deviceInstallId,
      ip: meta.ip,
    };
  }

  /**
   * Imzolangan HLS havolasi (faqat kirgan foydalanuvchiga). `?skip=1` — oldingi trek o'tkazib yuborildi
   * (bepul foydalanuvchi uchun soatlik limit, oshsa 429 `SKIP_LIMIT_REACHED`).
   */
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Get('tracks/:id/stream')
  @ApiZodQuery(streamQuerySchema)
  @ApiZodResponse(streamGrantSchema)
  stream(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @ZodQuery(streamQuerySchema) q: z.infer<typeof streamQuerySchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.playback.stream(user, id, q, this.ctx(req));
  }

  @Get('player/entitlements')
  @ApiZodResponse(playerEntitlementsSchema)
  entitlements(@CurrentUser() user: AuthUser) {
    return this.playback.entitlementsOf(user.id);
  }

  // ---------- Offline ----------
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('downloads')
  @ApiZodBody(createDownloadSchema)
  @ApiZodResponse(downloadLicenseSchema)
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(createDownloadSchema) body: CreateDownload,
    @Req() req: FastifyRequest,
  ) {
    return this.playback.createDownload(user, body.trackId, body.quality, this.ctx(req));
  }

  /** `X-Device-Id` berilsa — faqat shu qurilmadagilar. */
  @Get('downloads')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedDownloadsSchema)
  list(
    @CurrentUser() user: AuthUser,
    @ZodQuery(listQuerySchema) q: ListQuery,
    @Req() req: FastifyRequest,
  ) {
    return this.playback.list(user, q, this.ctx(req));
  }

  @Post('downloads/validate')
  @ApiZodBody(validateDownloadsSchema)
  @ApiZodResponse(validateDownloadsResultSchema)
  validate(
    @CurrentUser() user: AuthUser,
    @ZodBody(validateDownloadsSchema) body: { ids: string[] },
    @Req() req: FastifyRequest,
  ) {
    return this.playback.validate(user, body.ids, this.ctx(req));
  }

  @Post('downloads/:id/renew')
  @ApiZodResponse(downloadLicenseSchema)
  renew(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Req() req: FastifyRequest) {
    return this.playback.renew(user, id, this.ctx(req));
  }

  @Delete('downloads/:id')
  revoke(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Req() req: FastifyRequest) {
    return this.playback.revoke(user, id, this.ctx(req));
  }
}
