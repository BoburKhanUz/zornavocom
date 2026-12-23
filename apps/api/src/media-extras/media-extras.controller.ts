import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  idOrSlugParamSchema,
  ringtoneDownloadRequestSchema,
  ringtoneDownloadSchema,
  ringtoneQuotaSchema,
  ringtoneSummarySchema,
  videoDetailSchema,
  videoListQuerySchema,
  videoListSchema,
  videoPlaybackSchema,
  videoSummarySchema,
  videoViewResultSchema,
  videoViewSchema,
  type RingtoneDownloadRequest,
  type VideoListQuery,
  type VideoViewInput,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodQuery, ApiZodResponse, ZodBody, ZodQuery } from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import { VideosReadService } from './videos-read.service';

/** `:id` — UUID yoki slug (katalog bilan bir xil); noto'g'ri belgilar 404. */
function idParam(v: string): string {
  if (!idOrSlugParamSchema.safeParse(v).success) throw Errors.notFound();
  return v;
}

/**
 * Tinglovchi: klip/videolar va ringtonlar. Ro'yxat va sahifalar ochiq (katalog kabi), ijro, ko'rish hisobi va
 * rington yuklab olish — faqat kirgan foydalanuvchiga.
 */
@ApiTags('videos')
@Controller()
export class MediaExtrasController {
  constructor(
    private readonly videos: VideosReadService,
    private readonly read: CatalogReadService,
  ) {}

  @Public()
  @Get('videos')
  @ApiZodQuery(videoListQuerySchema)
  @ApiZodResponse(videoListSchema)
  async list(@ZodQuery(videoListQuerySchema) q: VideoListQuery, @Req() req: FastifyRequest, @CurrentUser() user?: AuthUser) {
    return this.videos.list(q, await this.read.viewer(req, user));
  }

  @Public()
  @Get('videos/:id')
  @ApiZodResponse(videoDetailSchema)
  async detail(@Param('id') id: string, @Req() req: FastifyRequest, @CurrentUser() user?: AuthUser) {
    return this.videos.detail(idParam(id), await this.read.viewer(req, user));
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('videos/:id/play')
  @ApiZodResponse(videoPlaybackSchema)
  async play(@Param('id') id: string, @Req() req: FastifyRequest, @CurrentUser() user: AuthUser) {
    return this.videos.playback(user, idParam(id), await this.read.viewer(req, user));
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('videos/:id/views')
  @HttpCode(200)
  @ApiZodBody(videoViewSchema)
  @ApiZodResponse(videoViewResultSchema)
  async view(@Param('id') id: string, @ZodBody(videoViewSchema) body: VideoViewInput, @Req() req: FastifyRequest, @CurrentUser() user: AuthUser) {
    return this.videos.recordView(user, idParam(id), body.watchedSec, await this.read.viewer(req, user));
  }

  @Public()
  @Get('tracks/:id/videos')
  @ApiZodResponse(z.array(videoSummarySchema))
  async trackVideos(@Param('id') id: string, @Req() req: FastifyRequest, @CurrentUser() user?: AuthUser) {
    return this.videos.forTrack(idParam(id), await this.read.viewer(req, user));
  }

  @Public()
  @Get('artists/:id/videos')
  @ApiZodResponse(z.array(videoSummarySchema))
  async artistVideos(@Param('id') id: string, @Req() req: FastifyRequest, @CurrentUser() user?: AuthUser) {
    return this.videos.forArtist(idParam(id), await this.read.viewer(req, user));
  }

  @Public()
  @Get('tracks/:id/ringtones')
  @ApiZodResponse(z.array(ringtoneSummarySchema))
  async trackRingtones(@Param('id') id: string, @Req() req: FastifyRequest, @CurrentUser() user?: AuthUser) {
    return this.videos.ringtonesForTrack(idParam(id), await this.read.viewer(req, user));
  }

  @Public()
  @Get('artists/:id/ringtones')
  @ApiZodResponse(z.array(ringtoneSummarySchema))
  artistRingtones(@Param('id') id: string) {
    return this.videos.ringtonesForArtist(idParam(id));
  }

  @ApiBearerAuth()
  @Get('me/ringtones/quota')
  @ApiZodResponse(ringtoneQuotaSchema)
  quota(@CurrentUser() user: AuthUser) {
    return this.videos.quota(user);
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('ringtones/:id/download')
  @HttpCode(200)
  @ApiZodBody(ringtoneDownloadRequestSchema)
  @ApiZodResponse(ringtoneDownloadSchema)
  download(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(ringtoneDownloadRequestSchema) body: RingtoneDownloadRequest, @CurrentUser() user: AuthUser) {
    return this.videos.download(user, id, body.format);
  }
}
