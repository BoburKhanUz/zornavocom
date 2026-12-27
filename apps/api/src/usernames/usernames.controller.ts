import { Controller, Get, Param, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  setUsernameSchema,
  usernameAvailabilityQuerySchema,
  usernameAvailabilitySchema,
  usernameProfileSchema,
  usernameStatusSchema,
  type SetUsername,
  type UsernameAvailabilityQuery,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { UsernamesService } from './usernames.service';

/** Ommaviy username: o'zini boshqarish (`/me/username*`) va `/u/<nom>` uchun profil (`/users/by-username/:username`). */
@ApiTags('users')
@ApiBearerAuth()
@Controller()
export class UsernamesController {
  constructor(private readonly usernames: UsernamesService) {}

  @Get('me/username')
  @ApiZodResponse(usernameStatusSchema)
  status(@CurrentUser() user: AuthUser) {
    return this.usernames.status(user.id);
  }

  /** IP bo'yicha throttler + foydalanuvchi bo'yicha `username_availability_per_minute` (settings). */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('me/username/availability')
  @ApiZodQuery(usernameAvailabilityQuerySchema)
  @ApiZodResponse(usernameAvailabilitySchema)
  availability(
    @CurrentUser() user: AuthUser,
    @ZodQuery(usernameAvailabilityQuerySchema) q: UsernameAvailabilityQuery,
  ) {
    return this.usernames.availability(user.id, q.username);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Put('me/username')
  @ApiZodBody(setUsernameSchema)
  @ApiZodResponse(usernameStatusSchema)
  set(
    @CurrentUser() user: AuthUser,
    @ZodBody(setUsernameSchema) body: SetUsername,
    @Req() req: FastifyRequest,
  ) {
    return this.usernames.set(user.id, body.username, requestMeta(req));
  }

  /** Ochiq (mehmon ham); eski nom yo'naltirish oynasida bo'lsa — `redirected: true` va joriy `username`. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('users/by-username/:username')
  @ApiZodResponse(usernameProfileSchema)
  profile(@Param('username') username: string, @CurrentUser() user?: AuthUser) {
    return this.usernames.profile(username.slice(0, 64), user?.id);
  }
}
