import { Controller, Get, Header, Param, ParseUUIDPipe, Post, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { uploadRequestSchema, uploadTicketSchema, type UploadRequest } from '@zornavo/shared';
import { CurrentUser } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { MediaService } from './media.service';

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

  // `GET /tracks/:id/stream` — PlayerController (src/player): skip limiti, hudud, 18+, erta kirish bilan.

  /** HLS shifrlash kaliti (16 bayt). Keshlanmaydi. */
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('media/keys/:keyId')
  @Header('Cache-Control', 'no-store, private')
  @Header('Content-Type', 'application/octet-stream')
  async key(@CurrentUser() user: AuthUser, @Param('keyId', new ParseUUIDPipe()) keyId: string) {
    return new StreamableFile(await this.media.hlsKey(user, keyId));
  }
}
