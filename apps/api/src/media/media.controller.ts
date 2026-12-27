import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  STREAM_KEY_TOKEN_HEADER,
  streamKeyTokenSchema,
  uploadRequestSchema,
  uploadTicketSchema,
  type UploadRequest,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { CurrentUser, GuestAllowed, Public } from '../common/decorators/auth.decorators';
import { requestMeta } from '../common/http/request-meta';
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

  /**
   * HLS shifrlash kaliti (16 bayt). Keshlanmaydi (`no-store, private`). Ochiq marshrut: presale preview kaliti
   * anonim tinglovchiga ham (faqat preview grant tokeni bilan); to'liq oqim kaliti — faqat kirgan foydalanuvchiga
   * (MediaService.hlsKey). Presale treklari uchun `x-zn-key-token` sarlavhasi majburiy.
   */
  @Public()
  @GuestAllowed()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('media/keys/:keyId')
  @Header('Cache-Control', 'no-store, private')
  @Header('Pragma', 'no-cache')
  @Header('Content-Type', 'application/octet-stream')
  async key(
    @CurrentUser() user: AuthUser | undefined,
    @Param('keyId', new ParseUUIDPipe()) keyId: string,
    @Req() req: FastifyRequest,
  ) {
    const raw = req.headers[STREAM_KEY_TOKEN_HEADER];
    const meta = requestMeta(req);
    return new StreamableFile(
      await this.media.hlsKey(user, keyId, {
        keyToken: typeof raw === 'string' ? raw : null,
        deviceInstallId: meta.deviceInstallId,
        ip: meta.ip,
      }),
    );
  }

  /**
   * Kalit tokenini yangilash (player muddati tugashidan oldin chaqiradi). Kirish huquqi qayta tekshiriladi,
   * presale treklarida qurilma "heartbeat"i (bir vaqtdagi qurilmalar limiti) yangilanadi.
   */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('media/key-token/:trackId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store, private')
  @ApiZodResponse(streamKeyTokenSchema)
  keyToken(
    @CurrentUser() user: AuthUser,
    @Param('trackId', new ParseUUIDPipe()) trackId: string,
    @Req() req: FastifyRequest,
  ) {
    const meta = requestMeta(req);
    return this.media.refreshKeyToken(user, trackId, { deviceInstallId: meta.deviceInstallId });
  }
}
