import { Controller, Delete, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  authResultSchema,
  telegramBotStartResultSchema,
  telegramBotVerifySchema,
  telegramLinkResultSchema,
  telegramStatusSchema,
  type TelegramBotVerify,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from '../auth/auth.service';
import { CurrentUser, GuestAllowed, Public } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { TelegramBotService } from './telegram-bot.service';

const THROTTLE = { default: { limit: 10, ttl: 60_000 } };

/** Telegram bot orqali kirish: bot kod beradi, kod shu yerda sessiyaga almashtiriladi. */
@ApiTags('auth')
@GuestAllowed()
@Controller('auth/telegram/bot')
export class TelegramAuthController {
  constructor(
    private readonly bot: TelegramBotService,
    private readonly auth: AuthService,
  ) {}

  @Public()
  @Throttle(THROTTLE)
  @Post('start')
  @HttpCode(200)
  @ApiZodResponse(telegramBotStartResultSchema)
  start(@Req() req: FastifyRequest) {
    return this.bot.startLogin(requestMeta(req));
  }

  @Public()
  @Throttle(THROTTLE)
  @Post('verify')
  @HttpCode(200)
  @ApiZodBody(telegramBotVerifySchema)
  @ApiZodResponse(authResultSchema)
  async verify(
    @ZodBody(telegramBotVerifySchema) body: TelegramBotVerify,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const owner = await this.bot.verifyLogin(body.requestId, body.code);
    const result = await this.auth.loginTelegramBot(owner, { req, reply });
    void this.bot.afterLogin(owner.telegramId, result.user.id);
    return result;
  }
}

/** Sozlamalar: bildirishnomalar uchun Telegram'ni ulash va uzish. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('me/telegram')
export class TelegramLinkController {
  constructor(private readonly bot: TelegramBotService) {}

  @Get()
  @ApiZodResponse(telegramStatusSchema)
  status(@CurrentUser() user: AuthUser) {
    return this.bot.status(user.id);
  }

  @Throttle(THROTTLE)
  @Post('link')
  @HttpCode(200)
  @ApiZodResponse(telegramLinkResultSchema)
  link(@CurrentUser() user: AuthUser) {
    return this.bot.startLink(user.id);
  }

  @Delete()
  @ApiZodResponse(telegramStatusSchema)
  unlink(@CurrentUser() user: AuthUser) {
    return this.bot.unlink(user.id);
  }
}
