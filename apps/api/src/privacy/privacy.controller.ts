import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  accountDeletionSchema,
  accountDeletionStatusSchema,
  dataExportDownloadSchema,
  dataRequestListSchema,
  dataRequestSchema,
  setAvatarSchema,
  userMeSchema,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { CurrentUser } from '../common/decorators/auth.decorators';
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

  /** Tayyor eksport faylini yuklab olish (5 daqiqalik imzolangan havola). */
  @Throttle({ default: { limit: 20, ttl: 3600_000 } })
  @Get('data-requests/:id/download')
  @ApiZodResponse(dataExportDownloadSchema)
  download(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.privacy.download(user.id, id, requestMeta(req));
  }

  /** O'chirish oqimi: imtiyoz muddati, kutilayotgan so'rov va qayta tasdiqlash usullari. */
  @Get('account-deletion')
  @ApiZodResponse(accountDeletionStatusSchema)
  deletionStatus(@CurrentUser() user: AuthUser) {
    return this.privacy.deletionStatus(user);
  }

  // IP chegarasi; foydalanuvchi bo'yicha — bitta ochiq so'rov + `data_export_cooldown_hours`.
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post('data-export')
  @ApiZodResponse(dataRequestSchema)
  export(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return this.privacy.requestExport(user.id, requestMeta(req));
  }

  /**
   * Akkauntni o'chirish so'rovi — qayta tasdiqlash talab qilinadi (`@StepUp()` bilan bir xil 5 daqiqa; faqat ijtimoiy
   * kirishli akkauntda — yangi kirish). Aks holda `403 STEP_UP_REQUIRED`, `details.methods` — mumkin bo'lgan usullar.
   */
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  @Post('account-deletion')
  @ApiZodBody(accountDeletionSchema)
  @ApiZodResponse(dataRequestSchema)
  requestDeletion(
    @CurrentUser() user: AuthUser,
    @ZodBody(accountDeletionSchema) body: { reason?: string },
    @Req() req: FastifyRequest,
  ) {
    return this.privacy.requestDeletion(user, body.reason, requestMeta(req));
  }

  @Delete('account-deletion')
  @ApiZodResponse(dataRequestSchema)
  cancelDeletion(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return this.privacy.cancelDeletion(user.id, requestMeta(req));
  }
}
