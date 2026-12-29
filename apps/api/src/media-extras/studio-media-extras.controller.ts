import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  studioMediaScopeQuerySchema,
  studioRingtoneCreateSchema,
  studioRingtoneSchema,
  studioRingtoneSourceTrackSchema,
  studioRingtoneSubmitResultSchema,
  studioRingtoneUpdateSchema,
  studioVideoCreateSchema,
  studioVideoReplaceFileSchema,
  studioVideoSchema,
  studioVideoSubmitResultSchema,
  studioVideoUpdateSchema,
  type StudioMediaScopeQuery,
  type StudioRingtoneCreate,
  type StudioRingtoneUpdate,
  type StudioVideoCreate,
  type StudioVideoReplaceFile,
  type StudioVideoUpdate,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { StudioMfaGuard } from '../studio/common/studio-mfa.guard';
import { StudioMediaExtrasService } from './studio-media-extras.service';

const uuidPipe = () => new ParseUUIDPipe();

/** Studio: klip/videolar va ringtonlar (`/studio/videos`, `/studio/ringtones`). Doira: `?mode=artist|label`. */
@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio')
export class StudioMediaExtrasController {
  constructor(private readonly svc: StudioMediaExtrasService) {}

  // ---------- videolar

  @Get('videos')
  @ApiZodQuery(studioMediaScopeQuerySchema)
  @ApiZodResponse(z.array(studioVideoSchema))
  videos(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioMediaScopeQuerySchema) q: StudioMediaScopeQuery,
  ) {
    return this.svc.listVideos(user, q);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('videos')
  @HttpCode(201)
  @ApiZodBody(studioVideoCreateSchema)
  @ApiZodResponse(studioVideoSchema)
  createVideo(
    @CurrentUser() user: AuthUser,
    @ZodBody(studioVideoCreateSchema) body: StudioVideoCreate,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.createVideo(user, body, req);
  }

  @Get('videos/:id')
  @ApiZodResponse(studioVideoSchema)
  video(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.svc.videoDetail(user, id);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Patch('videos/:id')
  @ApiZodBody(studioVideoUpdateSchema)
  @ApiZodResponse(studioVideoSchema)
  updateVideo(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(studioVideoUpdateSchema) body: StudioVideoUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.updateVideo(user, id, body, req);
  }

  /** Yuklangan klip faylini almashtirish: eskisi yangisi tayyor (va tasdiqlangan) bo'lguncha ijro etiladi. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('videos/:id/file')
  @HttpCode(200)
  @ApiZodBody(studioVideoReplaceFileSchema)
  @ApiZodResponse(studioVideoSchema)
  replaceVideoFile(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(studioVideoReplaceFileSchema) body: StudioVideoReplaceFile,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.replaceVideoFile(user, id, body, req);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('videos/:id/submit')
  @HttpCode(200)
  @ApiZodResponse(studioVideoSubmitResultSchema)
  submitVideo(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.submitVideo(user, id, req);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Delete('videos/:id')
  @HttpCode(204)
  async removeVideo(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    await this.svc.removeVideo(user, id, req);
  }

  // ---------- ringtonlar

  @Get('ringtones')
  @ApiZodQuery(studioMediaScopeQuerySchema)
  @ApiZodResponse(z.array(studioRingtoneSchema))
  ringtones(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioMediaScopeQuerySchema) q: StudioMediaScopeQuery,
  ) {
    return this.svc.listRingtones(user, q);
  }

  @Get('ringtones/source-tracks')
  @ApiZodQuery(studioMediaScopeQuerySchema)
  @ApiZodResponse(z.array(studioRingtoneSourceTrackSchema))
  sourceTracks(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioMediaScopeQuerySchema) q: StudioMediaScopeQuery,
  ) {
    return this.svc.sourceTracks(user, q);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('ringtones')
  @HttpCode(201)
  @ApiZodBody(studioRingtoneCreateSchema)
  @ApiZodResponse(studioRingtoneSchema)
  createRingtone(
    @CurrentUser() user: AuthUser,
    @ZodBody(studioRingtoneCreateSchema) body: StudioRingtoneCreate,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.createRingtone(user, body, req);
  }

  @Get('ringtones/:id')
  @ApiZodResponse(studioRingtoneSchema)
  ringtone(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.svc.ringtoneDetail(user, id);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Patch('ringtones/:id')
  @ApiZodBody(studioRingtoneUpdateSchema)
  @ApiZodResponse(studioRingtoneSchema)
  updateRingtone(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(studioRingtoneUpdateSchema) body: StudioRingtoneUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.updateRingtone(user, id, body, req);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('ringtones/:id/submit')
  @HttpCode(200)
  @ApiZodResponse(studioRingtoneSubmitResultSchema)
  submitRingtone(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.svc.submitRingtone(user, id, req);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Delete('ringtones/:id')
  @HttpCode(204)
  async removeRingtone(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    await this.svc.removeRingtone(user, id, req);
  }
}
