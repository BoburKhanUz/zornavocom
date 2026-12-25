import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  invitationAcceptSchema,
  invitationTokenAcceptSchema,
  invitationTokenPreviewSchema,
  LABEL_MEMBER_ROLES,
  labelArtistInviteSchema,
  labelArtistPermissionsSchema,
  labelArtistSchema,
  labelInvitationSchema,
  labelInviteResultSchema,
  labelMemberInviteSchema,
  labelProfileSchema,
  labelProfileUpdateSchema,
  labelTeamMemberSchema,
  myInvitationSchema,
  sentInvitationSchema,
  studioScopeQuerySchema,
  type LabelArtistInvite,
  type LabelMemberInvite,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, StepUp } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../../common/security/auth-user';
import { StudioMfaGuard } from '../common/studio-mfa.guard';
import { StudioScopeService } from '../common/studio-scope.service';
import { StudioLabelsService } from './studio-labels.service';

type Scope = z.infer<typeof studioScopeQuerySchema>;
const uuidPipe = () => new ParseUUIDPipe();
const permissionsBody = z.object({ permissions: labelArtistPermissionsSchema });
const roleBody = z.object({ role: z.enum(LABEL_MEMBER_ROLES) });
const INVITE_THROTTLE = { default: { limit: 20, ttl: 3_600_000 } };

@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio')
export class StudioLabelsController {
  constructor(
    private readonly labels: StudioLabelsService,
    private readonly scope: StudioScopeService,
  ) {}

  // ---------- Leybl profili ----------

  @Get('label')
  @ApiZodResponse(labelProfileSchema)
  async profile(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.labels.profile(user, await this.scope.labelId(user, q.labelId, 'viewer'));
  }

  @Patch('label')
  @ApiZodBody(labelProfileUpdateSchema)
  @ApiZodResponse(labelProfileSchema)
  async updateProfile(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @ZodBody(labelProfileUpdateSchema) body: z.infer<typeof labelProfileUpdateSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.updateProfile(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      body,
      req,
    );
  }

  // ---------- Roster ----------

  @Get('label/artists')
  @ApiZodResponse(z.array(labelArtistSchema))
  async roster(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.labels.roster(await this.scope.labelId(user, q.labelId, 'viewer'));
  }

  @Throttle(INVITE_THROTTLE)
  @Post('label/artists/invite')
  @HttpCode(201)
  @ApiZodBody(labelArtistInviteSchema)
  @ApiZodResponse(labelInviteResultSchema)
  async inviteArtist(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @ZodBody(labelArtistInviteSchema) body: LabelArtistInvite,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.inviteArtist(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      body,
      req,
    );
  }

  @Patch('label/artists/:artistId')
  @ApiZodBody(permissionsBody)
  @ApiZodResponse(labelArtistSchema)
  async updateArtist(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @Param('artistId', uuidPipe()) artistId: string,
    @ZodBody(permissionsBody) body: z.infer<typeof permissionsBody>,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.updateArtistPermissions(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      artistId,
      body.permissions,
      req,
    );
  }

  @Delete('label/artists/:artistId')
  @HttpCode(204)
  async removeArtist(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @Param('artistId', uuidPipe()) artistId: string,
    @Req() req: FastifyRequest,
  ) {
    await this.labels.removeArtist(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      artistId,
      req,
    );
  }

  @Get('label/invitations')
  @ApiZodResponse(z.array(sentInvitationSchema))
  async sent(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.labels.sentInvitations(await this.scope.labelId(user, q.labelId, 'manager'));
  }

  @Delete('label/invitations/:id')
  @HttpCode(204)
  async revoke(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    await this.labels.revokeInvitation(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      id,
      req,
    );
  }

  // ---------- Xodimlar ----------

  @Get('label/team')
  @ApiZodResponse(z.array(labelTeamMemberSchema))
  async team(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.labels.team(await this.scope.labelId(user, q.labelId, 'viewer'));
  }

  @Throttle(INVITE_THROTTLE)
  @Post('label/team')
  @HttpCode(201)
  @ApiZodBody(labelMemberInviteSchema)
  @ApiZodResponse(labelTeamMemberSchema)
  async inviteMember(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @ZodBody(labelMemberInviteSchema) body: LabelMemberInvite,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.inviteMember(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      body,
      req,
    );
  }

  /** Rolni o'zgartirish — qayta tasdiqlash (step-up) talab qilinadi. */
  @StepUp()
  @Patch('label/team/:userId')
  @ApiZodBody(roleBody)
  @ApiZodResponse(labelTeamMemberSchema)
  async updateRole(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @Param('userId', uuidPipe()) userId: string,
    @ZodBody(roleBody) body: z.infer<typeof roleBody>,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.updateMemberRole(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      userId,
      body.role,
      req,
    );
  }

  @StepUp()
  @Delete('label/team/:userId')
  @HttpCode(204)
  async removeMember(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @Param('userId', uuidPipe()) userId: string,
    @Req() req: FastifyRequest,
  ) {
    await this.labels.removeMember(
      user,
      await this.scope.labelId(user, q.labelId, 'viewer'),
      userId,
      req,
    );
  }

  // ---------- Menga kelgan takliflar ----------

  @Get('invitations')
  @ApiZodResponse(z.array(myInvitationSchema))
  mine(@CurrentUser() user: AuthUser) {
    return this.labels.myInvitations(user);
  }

  /** I-11: havola-taklif kartasi leybl nomini ko'rsatishi uchun (o'zgartirmaydi; qabul qilish shartlari bilan bir xil tekshiruv). */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('invitations/preview-token')
  @HttpCode(200)
  @ApiZodBody(invitationTokenPreviewSchema)
  @ApiZodResponse(myInvitationSchema)
  previewToken(
    @CurrentUser() user: AuthUser,
    @ZodBody(invitationTokenPreviewSchema) body: z.infer<typeof invitationTokenPreviewSchema>,
  ) {
    return this.labels.previewToken(user, body.token);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('invitations/accept-token')
  @HttpCode(200)
  @ApiZodBody(invitationTokenAcceptSchema)
  @ApiZodResponse(myInvitationSchema)
  acceptToken(
    @CurrentUser() user: AuthUser,
    @ZodBody(invitationTokenAcceptSchema) body: z.infer<typeof invitationTokenAcceptSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.respond(user, { token: body.token }, true, body.artistId, req);
  }

  @Post('invitations/:id/accept')
  @HttpCode(200)
  @ApiZodBody(invitationAcceptSchema)
  @ApiZodResponse(myInvitationSchema)
  accept(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Body(new ZodValidationPipe(invitationAcceptSchema.default({})))
    body: z.infer<typeof invitationAcceptSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.respond(user, { id }, true, body.artistId, req);
  }

  @Post('invitations/:id/decline')
  @HttpCode(200)
  @ApiZodResponse(myInvitationSchema)
  decline(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.respond(user, { id }, false, undefined, req);
  }

  /** Artist kabineti (eski yo'llar): faqat artist takliflari, `labelInvitationSchema` ko'rinishida. */
  @Get('artist/invitations')
  @ApiZodResponse(z.array(labelInvitationSchema))
  async artistInvitations(@CurrentUser() user: AuthUser) {
    return (await this.labels.myInvitations(user, 'artist')).map((i) => this.labels.toArtistDto(i));
  }

  @Post('artist/invitations/:id/accept')
  @HttpCode(200)
  @ApiZodResponse(labelInvitationSchema)
  async artistAccept(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.toArtistDto(await this.labels.respond(user, { id }, true, undefined, req));
  }

  @Post('artist/invitations/:id/decline')
  @HttpCode(200)
  @ApiZodResponse(labelInvitationSchema)
  async artistDecline(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.labels.toArtistDto(await this.labels.respond(user, { id }, false, undefined, req));
  }

  /** Artist leybldan chiqadi. */
  @Delete('artist/labels/:labelId')
  @HttpCode(204)
  async leave(
    @CurrentUser() user: AuthUser,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @Param('labelId', uuidPipe()) labelId: string,
    @Req() req: FastifyRequest,
  ) {
    await this.labels.leaveLabel(
      user,
      await this.scope.artistId(user, q.artistId, 'manage_members'),
      labelId,
      req,
    );
  }
}
