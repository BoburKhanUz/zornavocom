import { Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  listQuerySchema,
  pagedPublicUsersSchema,
  publicUserProfileSchema,
  toggleResultSchema,
  type ListQuery,
} from '@zornavo/shared';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import { ApiZodQuery, ApiZodResponse, ZodQuery } from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { SocialGraphService } from './social-graph.service';

const uuid = new ParseUUIDPipe();

/** Ommaviy foydalanuvchi profili va foydalanuvchilarga obuna. */
@ApiTags('social')
@ApiBearerAuth()
@Controller()
export class SocialGraphController {
  constructor(private readonly graph: SocialGraphService) {}

  /** Ochiq (mehmon ham ko'radi); kirgan bo'lsa — `isFollowing`/`isSelf`. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('users/:id')
  @ApiZodResponse(publicUserProfileSchema)
  profile(@Param('id', uuid) id: string, @CurrentUser() user?: AuthUser) {
    return this.graph.profile(id, user?.id);
  }

  @Get('me/following/users')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedPublicUsersSchema)
  following(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.graph.following(user.id, q);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Put('me/following/users/:id')
  @ApiZodResponse(toggleResultSchema)
  follow(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.graph.follow(user.id, id, true);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Delete('me/following/users/:id')
  @ApiZodResponse(toggleResultSchema)
  unfollow(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.graph.follow(user.id, id, false);
  }
}
