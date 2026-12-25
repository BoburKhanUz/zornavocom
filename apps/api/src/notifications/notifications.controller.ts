import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  markReadSchema,
  notificationListQuerySchema,
  notificationPreferencesSchema,
  pagedNotificationsSchema,
  registerPushTokenSchema,
  unreadCountSchema,
  unregisterPushTokenSchema,
  updateNotificationPreferencesSchema,
  type MarkRead,
  type NotificationPreferenceItem,
  type RegisterPushToken,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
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
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('me')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @ApiZodQuery(notificationListQuerySchema)
  @ApiZodResponse(pagedNotificationsSchema)
  list(
    @CurrentUser() user: AuthUser,
    @ZodQuery(notificationListQuerySchema) q: z.infer<typeof notificationListQuerySchema>,
  ) {
    return this.notifications.list(user.id, q);
  }

  @Get('notifications/unread-count')
  @ApiZodResponse(unreadCountSchema)
  unread(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user.id);
  }

  /** `{ ids: [...] }` yoki `{ all: true }`. */
  @Post('notifications/read')
  @ApiZodBody(markReadSchema)
  markRead(@CurrentUser() user: AuthUser, @ZodBody(markReadSchema) body: MarkRead) {
    return this.notifications.markRead(user.id, body);
  }

  @Post('notifications/:id/read')
  markOne(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.notifications.markRead(user.id, { ids: [id] });
  }

  @Delete('notifications/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.notifications.remove(user.id, id);
  }

  @Get('notification-preferences')
  @ApiZodResponse(notificationPreferencesSchema)
  prefs(@CurrentUser() user: AuthUser) {
    return this.notifications.preferences(user.id);
  }

  @Put('notification-preferences')
  @ApiZodBody(updateNotificationPreferencesSchema)
  @ApiZodResponse(notificationPreferencesSchema)
  updatePrefs(
    @CurrentUser() user: AuthUser,
    @ZodBody(updateNotificationPreferencesSchema) body: { items: NotificationPreferenceItem[] },
  ) {
    return this.notifications.updatePreferences(user.id, body.items);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('push-tokens')
  @ApiZodBody(registerPushTokenSchema)
  register(
    @CurrentUser() user: AuthUser,
    @ZodBody(registerPushTokenSchema) body: RegisterPushToken,
    @Req() req: FastifyRequest,
  ) {
    return this.notifications.registerPushToken(user.id, body, requestMeta(req).deviceInstallId);
  }

  @Post('push-tokens/unregister')
  @ApiZodBody(unregisterPushTokenSchema)
  unregister(
    @CurrentUser() user: AuthUser,
    @ZodBody(unregisterPushTokenSchema) body: { token: string },
  ) {
    return this.notifications.unregisterPushToken(user.id, body.token);
  }
}
