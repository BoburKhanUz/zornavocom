import { Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  studioArtistProfileSchema,
  studioArtistProfileUpdateSchema,
  studioScopeQuerySchema,
  type StudioArtistProfileUpdate,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { StudioMfaGuard } from '../common/studio-mfa.guard';
import { StudioScopeService } from '../common/studio-scope.service';
import { StudioProfileService } from './studio-profile.service';

type Scope = z.infer<typeof studioScopeQuerySchema>;

@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio/artist/profile')
export class StudioProfileController {
  constructor(
    private readonly profile: StudioProfileService,
    private readonly scope: StudioScopeService,
  ) {}

  @Get()
  @ApiZodResponse(studioArtistProfileSchema)
  async get(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.profile.get(user, await this.scope.artistId(user, q.artistId, 'view'));
  }

  @Patch()
  @ApiZodBody(studioArtistProfileUpdateSchema)
  @ApiZodResponse(studioArtistProfileSchema)
  async update(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @ZodBody(studioArtistProfileUpdateSchema) body: StudioArtistProfileUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.profile.update(
      user,
      await this.scope.artistId(user, q.artistId, 'view'),
      body,
      req,
    );
  }
}
