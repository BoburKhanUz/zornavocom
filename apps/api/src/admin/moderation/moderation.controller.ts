import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  moderationDecideSchema,
  moderationQueueQuerySchema,
  type ModerationDecide,
  type ModerationQueueQuery,
} from '@zornavo/shared';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermission,
  RoutineStepUp,
} from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { ModerationService } from './moderation.service';

const previewQuery = z.object({ trackId: z.string().uuid().optional() });

/** Moderatsiya navbati. Hammasi: staff + 2FA + `moderation.review`; qarorlar step-up bilan. */
@ApiTags('admin/moderation')
@ApiBearerAuth()
@Controller('admin/moderation')
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @RequirePermission('moderation.review')
  @Get('items')
  @ApiZodQuery(moderationQueueQuerySchema)
  list(
    @ZodQuery(moderationQueueQuerySchema) q: ModerationQueueQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.moderation.list(q, user);
  }

  @RequirePermission('moderation.review')
  @Get('items/:id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.moderation.get(id);
  }

  @RequirePermission('moderation.review')
  @Get('items/:id/history')
  history(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.moderation.history(id);
  }

  /** Qisqa muddatli imzolangan tinglash (klip uchun — ko'rish) havolasi (`moderation_preview_ttl_sec`). */
  @RequirePermission('moderation.review')
  @Get('items/:id/preview')
  @ApiZodQuery(previewQuery)
  preview(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(previewQuery) q: z.infer<typeof previewQuery>,
  ) {
    return this.moderation.previewUrl(id, q.trackId);
  }

  @RequirePermission('moderation.review')
  @Post('items/:id/claim')
  @HttpCode(200)
  claim(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.moderation.claim(id, user);
  }

  @RequirePermission('moderation.review')
  @Post('items/:id/release')
  @HttpCode(204)
  release(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.moderation.release(id, user);
  }

  /** Bir yoki bir nechta element bo'yicha qaror. Har bir element natijasi alohida (qisman muvaffaqiyat). */
  @RequirePermission('moderation.review')
  @RoutineStepUp(1800)
  @Post('decisions')
  @HttpCode(200)
  @ApiZodBody(moderationDecideSchema)
  decide(@ZodBody(moderationDecideSchema) body: ModerationDecide, @CurrentUser() user: AuthUser) {
    return this.moderation.decide(body, user);
  }
}
