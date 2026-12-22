import { Controller, Delete, Get, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { accountDeletionSchema, dataRequestListSchema, dataRequestSchema, setAvatarSchema, userMeSchema } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { CurrentUser, StepUp } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { PrivacyService } from './privacy.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('me')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  /** Avatar: avval `POST /media/uploads` (usage `avatar`) + `/complete`, keyin shu assetId. */
  @Put('avatar')
  @ApiZodBody(setAvatarSchema)
  @ApiZodResponse(userMeSchema)
  setAvatar(@CurrentUser() user: AuthUser, @ZodBody(setAvatarSchema) body: { assetId: string }) {
    return this.privacy.setAvatar(user.id, body.assetId);
  }

  @Delete('avatar')
  @ApiZodResponse(userMeSchema)
  removeAvatar(@CurrentUser() user: AuthUser) {
    return this.privacy.setAvatar(user.id, null);
  }

  @Get('data-requests')
  @ApiZodResponse(dataRequestListSchema)
  list(@CurrentUser() user: AuthUser) {
    return this.privacy.list(user.id);
  }

  // IP chegarasi; foydalanuvchi bo'yicha — bitta ochiq so'rov + `data_export_cooldown_hours`.
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post('data-export')
  @ApiZodResponse(dataRequestSchema)
  export(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return this.privacy.requestExport(user.id, requestMeta(req));
  }

  /** Akkauntni o'chirish so'rovi — qayta tasdiqlash (step-up) talab qilinadi. */
  @StepUp()
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  @Post('account-deletion')
  @ApiZodBody(accountDeletionSchema)
  @ApiZodResponse(dataRequestSchema)
  requestDeletion(@CurrentUser() user: AuthUser, @ZodBody(accountDeletionSchema) body: { reason?: string }, @Req() req: FastifyRequest) {
    return this.privacy.requestDeletion(user.id, body.reason, requestMeta(req));
  }

  @Delete('account-deletion')
  @ApiZodResponse(dataRequestSchema)
  cancelDeletion(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return this.privacy.cancelDeletion(user.id, requestMeta(req));
  }
}
