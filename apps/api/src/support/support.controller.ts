import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  createSupportTicketSchema,
  dataExportDownloadSchema,
  supportAttachmentUploadSchema,
  supportAttachmentLimitsSchema,
  supportReplySchema,
  uploadTicketSchema,
  userSupportTicketDetailSchema,
  userSupportTicketListSchema,
  type CreateSupportTicket,
  type SupportAttachmentUpload,
  type SupportReply,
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
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { SupportService } from './support.service';

const uuid = new ParseUUIDPipe();
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

/** Tinglovchi murojaatlari ("Yordam / Qo'llab-quvvatlash"). Hammasi kirish talab qiladi va faqat o'z murojaatlari. */
@ApiTags('support')
@ApiBearerAuth()
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('tickets')
  @ApiZodQuery(listQuery)
  @ApiZodResponse(userSupportTicketListSchema)
  list(@CurrentUser() user: AuthUser, @ZodQuery(listQuery) q: z.infer<typeof listQuery>) {
    return this.support.list(user.id, q);
  }

  /** IP chegarasi; foydalanuvchi bo'yicha — `support_tickets_per_day` va `support_open_tickets_max` (settings). */
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post('tickets')
  @ApiZodBody(createSupportTicketSchema)
  @ApiZodResponse(userSupportTicketDetailSchema)
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(createSupportTicketSchema) body: CreateSupportTicket,
    @Req() req: FastifyRequest,
  ) {
    return this.support.create(user.id, body, requestMeta(req));
  }

  @Get('tickets/:id')
  @ApiZodResponse(userSupportTicketDetailSchema)
  detail(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.support.detail(user.id, id);
  }

  @Throttle({ default: { limit: 30, ttl: 3600_000 } })
  @Post('tickets/:id/messages')
  @ApiZodBody(supportReplySchema)
  @ApiZodResponse(userSupportTicketDetailSchema)
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @ZodBody(supportReplySchema) body: SupportReply,
  ) {
    return this.support.reply(user.id, id, body);
  }

  @Post('tickets/:id/resolve')
  @HttpCode(200)
  @ApiZodResponse(userSupportTicketDetailSchema)
  resolve(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.support.resolve(user.id, id);
  }

  /** Ilova chegaralari (hajm, soni, turlar) — `settings.support_attachment_limits`. */
  @Get('limits')
  @ApiZodResponse(supportAttachmentLimitsSchema)
  limits() {
    return this.support.limits();
  }

  /** Ilova yuklash: maxfiy bucketga imzolangan PUT, keyin `POST /media/uploads/:id/complete` (magic bytes tekshiruvi). */
  @Throttle({ default: { limit: 20, ttl: 3600_000 } })
  @Post('attachments')
  @ApiZodBody(supportAttachmentUploadSchema)
  @ApiZodResponse(uploadTicketSchema)
  attachment(
    @CurrentUser() user: AuthUser,
    @ZodBody(supportAttachmentUploadSchema) body: SupportAttachmentUpload,
  ) {
    return this.support.attachmentUpload(user.id, body);
  }

  @Throttle({ default: { limit: 60, ttl: 3600_000 } })
  @Get('tickets/:id/attachments/:assetId')
  @ApiZodResponse(dataExportDownloadSchema)
  attachmentUrl(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @Param('assetId', uuid) assetId: string,
  ) {
    return this.support.attachmentUrl(user.id, id, assetId);
  }
}
