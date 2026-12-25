import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  commentSchema,
  createCommentSchema,
  createShareSchema,
  listQuerySchema,
  pagedCommentsSchema,
  reportSchema,
  shareLinkSchema,
  shareMetaSchema,
  shortLinkResolveSchema,
  SHAREABLE_TYPES,
  toggleResultSchema,
  type CreateComment,
  type CreateShare,
  type ListQuery,
  type ReportInput,
} from '@zornavo/shared';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { CommentsService } from './comments.service';
import { SharesService } from './shares.service';

const uuid = new ParseUUIDPipe();
const shareType = new ZodValidationPipe(z.enum(SHAREABLE_TYPES));

@ApiTags('social')
@ApiBearerAuth()
@Controller()
export class SocialController {
  constructor(
    private readonly comments: CommentsService,
    private readonly shares: SharesService,
  ) {}

  // ---------- Izohlar ----------
  @Public()
  @Get('tracks/:id/comments')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedCommentsSchema)
  trackComments(
    @Param('id', uuid) id: string,
    @ZodQuery(listQuerySchema) q: ListQuery,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.comments.listForTrack(id, user?.id, q);
  }

  @Public()
  @Get('comments/:id/replies')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedCommentsSchema)
  replies(
    @Param('id', uuid) id: string,
    @ZodQuery(listQuerySchema) q: ListQuery,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.comments.replies(id, user?.id, q);
  }

  // IP bo'yicha keng chegara (NAT/mobil operatorlar); foydalanuvchi limiti — `comment_rate_limit_per_hour` (Redis).
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('tracks/:id/comments')
  @ApiZodBody(createCommentSchema)
  @ApiZodResponse(commentSchema)
  create(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @ZodBody(createCommentSchema) body: CreateComment,
  ) {
    return this.comments.create(user, id, body);
  }

  @Delete('comments/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.comments.remove(user.id, id);
  }

  @Put('comments/:id/like')
  @ApiZodResponse(toggleResultSchema)
  like(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.comments.like(user.id, id, true);
  }

  @Delete('comments/:id/like')
  @ApiZodResponse(toggleResultSchema)
  unlike(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.comments.like(user.id, id, false);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('comments/:id/report')
  @ApiZodBody(reportSchema)
  report(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @ZodBody(reportSchema) body: ReportInput,
  ) {
    return this.comments.report(user.id, id, body);
  }

  // ---------- Ulashish ----------
  /** OG metama'lumot (web server-render uchun, ochiq). */
  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Get('share/:type/:id')
  @ApiZodResponse(shareMetaSchema)
  meta(
    @Param('type', shareType) type: (typeof SHAREABLE_TYPES)[number],
    @Param('id', uuid) id: string,
  ) {
    return this.shares.meta(type, id);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('shares')
  @ApiZodBody(createShareSchema)
  @ApiZodResponse(shareLinkSchema)
  share(@CurrentUser() user: AuthUser, @ZodBody(createShareSchema) body: CreateShare) {
    return this.shares.create(user.id, body);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('s/:code')
  @ApiZodResponse(shortLinkResolveSchema)
  resolve(@Param('code') code: string) {
    return this.shares.resolve(code);
  }
}
