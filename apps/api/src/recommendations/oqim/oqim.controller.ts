import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  audioFeaturesBackfillResultSchema,
  audioFeaturesBackfillSchema,
  dislikesPageSchema,
  dislikesQuerySchema,
  isDefaultOqimSettings,
  JOBS,
  oqimBatchSchema,
  oqimFeedbackResultSchema,
  oqimFeedbackSchema,
  oqimNextQuerySchema,
  oqimPreferencesSchema,
  oqimSettingsSchema,
  oqimStartSchema,
  trackOqimTagsSchema,
  trackOqimTagsViewSchema,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { CurrentUser, RequirePermission } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { CatalogReadService } from '../../discovery/common/catalog-read.service';
import { QueueProducer } from '../../queues/queue-producer.service';
import { DislikesService } from './dislikes.service';
import { OqimAccessService } from './oqim-access.service';
import { OqimService } from './oqim.service';
import { OqimTagsService } from './oqim-tags.service';

/**
 * Oqim (shaxsiy cheksiz oqim) — faqat kirgan foydalanuvchi (global JWT guard); sessiya va "yoqmadi" ro'yxati
 * faqat egasiniki (Redis kalitida/so'rovda userId — boshqa foydalanuvchi sessiyasi 404). Yozish endpointlari
 * cheklangan (Throttle). Admin: trek teglari va audio xususiyatlari backfill.
 */
@ApiTags('oqim')
@ApiBearerAuth()
@Controller()
export class OqimController {
  constructor(
    private readonly oqim: OqimService,
    private readonly dislikes: DislikesService,
    private readonly tags: OqimTagsService,
    private readonly read: CatalogReadService,
    private readonly queues: QueueProducer,
    private readonly access: OqimAccessService,
  ) {}

  @Get('oqim/preferences')
  @ApiZodResponse(oqimPreferencesSchema)
  preferences(@CurrentUser() user: AuthUser) {
    return this.oqim.preferences(user.id);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Put('oqim/preferences')
  @ApiZodBody(oqimSettingsSchema)
  @ApiZodResponse(oqimPreferencesSchema)
  async savePreferences(
    @ZodBody(oqimSettingsSchema) body: z.output<typeof oqimSettingsSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    if (!isDefaultOqimSettings(body)) await this.access.requireTune(user.id);
    return this.oqim.savePreferences(user.id, body);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('oqim/start')
  @HttpCode(200)
  @ApiZodBody(oqimStartSchema)
  @ApiZodResponse(oqimBatchSchema)
  async start(
    @ZodBody(oqimStartSchema) body: z.output<typeof oqimStartSchema>,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthUser,
  ) {
    const caps = await this.access.requirePlay(user.id);
    if (!caps.oqimCanTune && !isDefaultOqimSettings(body.settings))
      await this.access.requireTune(user.id);
    const viewer = await this.read.viewer(req, user);
    return this.oqim.start(
      body.settings,
      body.limit,
      { ...viewer, userId: user.id },
      { trackId: body.seedTrackId, artistId: body.seedArtistId, albumId: body.seedAlbumId },
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('oqim/:sessionId/next')
  @ApiZodQuery(oqimNextQuerySchema)
  @ApiZodResponse(oqimBatchSchema)
  async next(
    @Param('sessionId') sessionId: string,
    @ZodQuery(oqimNextQuerySchema) q: z.infer<typeof oqimNextQuerySchema>,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthUser,
  ) {
    await this.access.requirePlay(user.id);
    const viewer = await this.read.viewer(req, user);
    return this.oqim.next(sessionId, q.limit, { ...viewer, userId: user.id });
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('oqim/:sessionId/feedback')
  @HttpCode(200)
  @ApiZodBody(oqimFeedbackSchema)
  @ApiZodResponse(oqimFeedbackResultSchema)
  async feedback(
    @Param('sessionId') sessionId: string,
    @ZodBody(oqimFeedbackSchema) body: z.output<typeof oqimFeedbackSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    // Passiv signallar (like/skip/complete) — tinglay oladigan har kimdan; faol sozlash (dislike/kamroq) — oqimCanTune.
    if (body.kind === 'dislike' || body.kind === 'less_like_this')
      await this.access.requireTune(user.id);
    else await this.access.requirePlay(user.id);
    return this.oqim.feedback(sessionId, body, user.id);
  }

  // ---------------------------------------------------------------- doimiy "yoqmadi"
  @Get('me/dislikes')
  @ApiZodQuery(dislikesQuerySchema)
  @ApiZodResponse(dislikesPageSchema)
  async listDislikes(
    @ZodQuery(dislikesQuerySchema) q: z.infer<typeof dislikesQuerySchema>,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return this.dislikes.list({ ...viewer, userId: user.id }, q);
  }

  /** Oqimdan tashqarida (trek menyusi) "Yoqmadi". */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Put('me/dislikes/:trackId')
  @HttpCode(200)
  async addDislike(
    @Param('trackId', new ParseUUIDPipe()) trackId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.access.requireTune(user.id);
    await this.dislikes.add(user.id, trackId, 'menu');
    return { active: true };
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Delete('me/dislikes/:trackId')
  @HttpCode(200)
  async removeDislike(
    @Param('trackId', new ParseUUIDPipe()) trackId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.dislikes.remove(user.id, trackId);
    return { active: false };
  }

  // ---------------------------------------------------------------- admin
  @RequirePermission('catalog.read')
  @Get('admin/oqim/tracks/:id/tags')
  @ApiZodResponse(trackOqimTagsViewSchema)
  trackTags(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.tags.view(id);
  }

  @RequirePermission('catalog.write')
  @Audit('catalog.track.oqim_tags', { entityType: 'track', entityIdParam: 'id' })
  @Put('admin/oqim/tracks/:id/tags')
  @ApiZodBody(trackOqimTagsSchema)
  @ApiZodResponse(trackOqimTagsViewSchema)
  async setTrackTags(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(trackOqimTagsSchema) body: z.infer<typeof trackOqimTagsSchema>,
  ) {
    await this.tags.set(id, body, 'editorial');
    return this.tags.view(id);
  }

  @RequirePermission('ops.manage')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Audit('oqim.audio_features.backfill', { entityType: 'track' })
  @Post('admin/oqim/audio-features/backfill')
  @HttpCode(200)
  @ApiZodBody(audioFeaturesBackfillSchema)
  @ApiZodResponse(audioFeaturesBackfillResultSchema)
  async backfill(
    @ZodBody(audioFeaturesBackfillSchema) body: z.output<typeof audioFeaturesBackfillSchema>,
  ) {
    const jobId = await this.queues.add(JOBS.audioFeaturesBackfill, {
      afterTrackId: null,
      force: body.force,
      ...(body.limit ? { remaining: body.limit } : {}),
    });
    return { enqueued: true as const, jobId: jobId ?? null };
  }
}
