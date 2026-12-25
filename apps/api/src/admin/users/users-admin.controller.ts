import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ROLES,
  adminListQuerySchema,
  attachmentUploadSchema,
  privacyDecisionSchema,
  roleChangeSchema,
  staffMfaResetSchema,
  ticketPatchSchema,
  ticketReplySchema,
  userBanSchema,
  userUnbanSchema,
  viewAsSchema,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { CurrentUser, RequirePermission, StepUp } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { SupportPrivacyService } from './support-privacy.service';
import { UsersAdminService } from './users-admin.service';

const usersQuery = adminListQuerySchema.extend({
  status: z.enum(['active', 'blocked']).optional(),
  role: z.enum(ROLES).optional(),
});
const ticketsQuery = adminListQuerySchema.extend({
  status: z.enum(['open', 'pending', 'resolved', 'all']).default('all'),
});
const privacyQuery = adminListQuerySchema.extend({
  status: z.enum(['open', 'all']).default('all'),
});
type B<T extends z.ZodTypeAny> = z.infer<T>;
const Uuid = (name: string) => Param(name, new ParseUUIDPipe());

/** Foydalanuvchilar, qo'llab-quvvatlash va maxfiylik so'rovlari. */
@ApiTags('admin/users')
@ApiBearerAuth()
@Controller('admin')
export class UsersAdminController {
  constructor(
    private readonly users: UsersAdminService,
    private readonly support: SupportPrivacyService,
  ) {}

  @RequirePermission('users.read')
  @Get('users')
  @ApiZodQuery(usersQuery)
  list(@ZodQuery(usersQuery) q: B<typeof usersQuery>, @CurrentUser() user: AuthUser) {
    return this.users.list(q, user);
  }

  @RequirePermission('users.read')
  @Get('users/:id')
  detail(@Uuid('id') id: string, @CurrentUser() user: AuthUser) {
    return this.users.detail(id, user);
  }

  /** Ban: `days = 0` va `full` — muddatsiz blok. */
  @RequirePermission('users.block')
  @StepUp(600)
  @Audit('user.ban', { entityType: 'user', entityIdParam: 'id' })
  @Post('users/:id/ban')
  @ApiZodBody(userBanSchema)
  ban(
    @Uuid('id') id: string,
    @ZodBody(userBanSchema) body: B<typeof userBanSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.users.ban(id, body, user);
  }

  @RequirePermission('users.block')
  @StepUp(600)
  @Audit('user.unban', { entityType: 'user', entityIdParam: 'id' })
  @Post('users/:id/unban')
  @HttpCode(200)
  @ApiZodBody(userUnbanSchema)
  unban(
    @Uuid('id') id: string,
    @ZodBody(userUnbanSchema) body: B<typeof userUnbanSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.users.unban(id, body.reason, user);
  }

  @RequirePermission('users.block')
  @StepUp(600)
  @Audit('user.sessions.revoke', { entityType: 'user', entityIdParam: 'id' })
  @Post('users/:id/revoke-sessions')
  @HttpCode(200)
  revokeSessions(@Uuid('id') id: string, @CurrentUser() user: AuthUser) {
    return this.users.revokeSessions(id, user);
  }

  /** Rollarni o'zgartirish — to'rt ko'z: 202 + approval so'rovi; boshqa admin tasdiqlagach qo'llanadi. */
  @RequirePermission('users.roles')
  @StepUp(600)
  @Post('users/:id/roles')
  @ApiZodBody(roleChangeSchema)
  async roles(
    @Uuid('id') id: string,
    @ZodBody(roleChangeSchema) body: B<typeof roleChangeSchema>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.users.requestRoles(id, body, user),
    };
  }

  /** Yo'qolgan qurilma: xodim 2FA'sini tiklash — to'rt ko'z + step-up; tasdiqlovchi yangi enrolment tokenini oladi. */
  @RequirePermission('admins.manage')
  @StepUp(300)
  @Post('users/:id/staff-mfa-reset')
  @ApiZodBody(staffMfaResetSchema)
  async mfaReset(
    @Uuid('id') id: string,
    @ZodBody(staffMfaResetSchema) body: B<typeof staffMfaResetSchema>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.users.requestMfaReset(id, body, user),
    };
  }

  @RequirePermission('users.impersonate')
  @StepUp(600)
  @Post('users/:id/view-as')
  @ApiZodBody(viewAsSchema)
  startViewAs(
    @Uuid('id') id: string,
    @ZodBody(viewAsSchema) body: B<typeof viewAsSchema>,
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
  ) {
    const m = requestMeta(req);
    return this.users.startViewAs(id, body.reason, user, { ip: m.ip, userAgent: m.userAgent });
  }

  @RequirePermission('users.impersonate')
  @Get('users/:id/view-as/:sid')
  viewAs(@Uuid('id') id: string, @Uuid('sid') sid: string, @CurrentUser() user: AuthUser) {
    return this.users.viewAs(id, sid, user);
  }

  @RequirePermission('users.impersonate')
  @Delete('users/:id/view-as/:sid')
  @HttpCode(204)
  endViewAs(@Uuid('id') id: string, @Uuid('sid') sid: string, @CurrentUser() user: AuthUser) {
    return this.users.endViewAs(id, sid, user);
  }

  // ---------------- qo'llab-quvvatlash

  @RequirePermission('support.manage')
  @Get('support/tickets')
  @ApiZodQuery(ticketsQuery)
  tickets(@ZodQuery(ticketsQuery) q: B<typeof ticketsQuery>) {
    return this.support.tickets(q);
  }

  @RequirePermission('support.manage')
  @Get('support/tickets/:id')
  ticket(@Uuid('id') id: string) {
    return this.support.ticket(id);
  }

  @RequirePermission('support.manage')
  @Audit('support.ticket.reply', { entityType: 'support_ticket', entityIdParam: 'id' })
  @Post('support/tickets/:id/replies')
  @ApiZodBody(ticketReplySchema)
  reply(
    @Uuid('id') id: string,
    @ZodBody(ticketReplySchema) body: B<typeof ticketReplySchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.support.reply(id, body, user);
  }

  @RequirePermission('support.manage')
  @Audit('support.ticket.update', { entityType: 'support_ticket', entityIdParam: 'id' })
  @Patch('support/tickets/:id')
  @ApiZodBody(ticketPatchSchema)
  patchTicket(
    @Uuid('id') id: string,
    @ZodBody(ticketPatchSchema) body: B<typeof ticketPatchSchema>,
  ) {
    return this.support.patchTicket(id, body);
  }

  @RequirePermission('support.manage')
  @Post('support/attachments')
  @ApiZodBody(attachmentUploadSchema)
  attachmentUpload(
    @ZodBody(attachmentUploadSchema) body: B<typeof attachmentUploadSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.support.attachmentUpload(body, user);
  }

  @RequirePermission('support.manage')
  @Get('support/tickets/:id/attachments/:assetId')
  @Header('Cache-Control', 'no-store')
  attachment(
    @Uuid('id') id: string,
    @Uuid('assetId') assetId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.support.attachmentUrl(id, assetId, user);
  }

  // ---------------- maxfiylik

  @RequirePermission('privacy.manage')
  @Get('privacy/requests')
  @ApiZodQuery(privacyQuery)
  privacy(@ZodQuery(privacyQuery) q: B<typeof privacyQuery>) {
    return this.support.privacyRequests(q);
  }

  @RequirePermission('privacy.manage')
  @StepUp(600)
  @Post('privacy/requests/:id/decision')
  @HttpCode(200)
  @ApiZodBody(privacyDecisionSchema)
  privacyDecide(
    @Uuid('id') id: string,
    @ZodBody(privacyDecisionSchema) body: B<typeof privacyDecisionSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.support.privacyDecide(id, body, user);
  }
}
