import { Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AUDIO_QUALITIES, streamUrlSchema, uploadRequestSchema, uploadTicketSchema, type UploadRequest } from '@zornavo/shared';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { MediaService } from './media.service';

const qualityQuery = z.enum(AUDIO_QUALITIES).optional();

@ApiTags('media')
@ApiBearerAuth()
@Controller()
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /** To'g'ridan-to'g'ri R2'ga yuklash uchun imzolangan PUT havola (qisqa muddatli, tur va hajm imzoda). */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('media/uploads')
  @ApiZodBody(uploadRequestSchema)
  @ApiZodResponse(uploadTicketSchema)
  createUpload(@CurrentUser() user: AuthUser, @ZodBody(uploadRequestSchema) body: UploadRequest) {
    return this.media.createUpload(user, body);
  }

  @Post('media/uploads/:id/complete')
  completeUpload(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.media.completeUpload(user, id);
  }

  /** Imzolangan HLS havolasi (faqat kirgan foydalanuvchiga). */
  @Get('tracks/:id/stream')
  @ApiZodResponse(streamUrlSchema)
  stream(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('quality', new ZodValidationPipe(qualityQuery)) quality?: z.infer<typeof qualityQuery>,
  ) {
    return this.media.streamUrl(user, id, quality);
  }

  /** HLS shifrlash kaliti (16 bayt). Keshlanmaydi. */
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('media/keys/:keyId')
  @Header('Cache-Control', 'no-store, private')
  @Header('Content-Type', 'application/octet-stream')
  async key(@CurrentUser() user: AuthUser, @Param('keyId', new ParseUUIDPipe()) keyId: string) {
    return new StreamableFile(await this.media.hlsKey(user, keyId));
  }
}
