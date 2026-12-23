import { Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { APPROVAL_STATUSES, approvalCreateSchema } from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { AuthService } from '../auth/auth.service';
import { CurrentUser, RequirePermission, Roles, StepUp } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodQuery, ZodBody, ZodQuery } from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { requiresFourEyes } from '../settings/settings.registry';
import { SettingsService } from '../settings/settings.service';
import { UsersService } from '../users/users.service';
import { ApprovalService } from './approval.service';
import { UsersAdminService } from './users/users-admin.service';

const settingBody = z.object({ value: z.unknown(), reason: z.string().max(500).optional() });
const auditQuery = z.object({
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(128).optional(),
  actorUserId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.string().datetime().optional(),
});
const approvalsQuery = z.object({
  status: z.enum(APPROVAL_STATUSES).optional(),
  action: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const decisionBody = z.object({ note: z.string().max(1000).optional() }).nullish().transform((v) => ({ note: v?.note }));
const blockBody = z.object({ reason: z.string().min(3).max(1000) });
const banBody = z.object({
  scope: z.enum(['full', 'comments', 'uploads', 'payments']).default('full'),
  reason: z.string().min(3).max(1000),
  until: z.string().datetime().nullish(),
});

/**
 * Admin panel uchun boshlang'ich endpointlar. Hammasi: staff + 2FA + admin ruxsati (RolesGuard), o'zgartirishlar — step-up + audit.
 * Audit jurnali faqat o'qiladi: o'zgartirish/o'chirish endpointi yo'q (DB triggeri ham taqiqlaydi).
 * Sezgir sozlamalar (`FOUR_EYES_SETTING_KEYS`) — to'rt ko'z: so'rov → boshqa admin tasdig'i → qo'llanadi.
 */

/** Umumiy `PUT /admin/settings/:key` orqali o'zgartirilmaydigan sozlamalar → maxsus endpoint. */
const DEDICATED_SETTING_ENDPOINTS: Partial<Record<string, string>> = {
  admin_ip_allowlist_enabled: '/admin/security/ip-allowlist/enforcement',
};
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalService,
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly usersAdmin: UsersAdminService,
  ) {}

  @RequirePermission('settings.manage')
  @Get('settings')
  allSettings() {
    return this.settings.getAll(false);
  }

  /**
   * Oddiy sozlama — darhol qo'llanadi (200). Sezgir sozlama — `202 { approvalRequest }`: boshqa admin
   * `POST /admin/approval-requests/:id/approve` bilan tasdiqlagach qo'llanadi.
   */
  @RequirePermission('settings.manage')
  @StepUp(600)
  @Audit('settings.update', { entityType: 'setting', entityIdParam: 'key' })
  @Put('settings/:key')
  @ApiZodBody(settingBody)
  async updateSetting(
    @Param('key') key: string,
    @ZodBody(settingBody) body: z.infer<typeof settingBody>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (!this.settings.isKnownKey(key)) throw Errors.notFound('Sozlama topilmadi');
    // Maxsus endpoint orqali boshqariladigan sozlamalar: u yerda qo'shimcha ruxsat (security.manage) va biznes tekshiruvlari
    // (bo'sh ro'yxat, so'rovchining IP'si — LOCKOUT_PREVENTED) bor. Umumiy PUT ularni chetlab o'tmasin.
    const dedicated = DEDICATED_SETTING_ENDPOINTS[key];
    if (dedicated) throw Errors.badRequest('SETTING_DEDICATED_ENDPOINT', 'Bu sozlama alohida sahifa orqali o\'zgartiriladi', { endpoint: dedicated });
    if (requiresFourEyes(key)) {
      void reply.status(202);
      return { key, approvalRequired: true as const, approvalRequest: await this.approvals.requestSettingChange(key, body.value, user.id, body.reason) };
    }
    return { key, value: await this.settings.set(key, body.value, user.id) };
  }

  // ---------- To'rt ko'z: tasdiq so'rovlari ----------
  // Ro'yxat/qaror: istalgan xodim (2FA), lekin har bir amal uchun ruxsat ApprovalService'da (handler.approvePermission).

  @Roles('staff')
  @Get('approval-requests')
  @ApiZodQuery(approvalsQuery)
  listApprovals(@ZodQuery(approvalsQuery) q: z.infer<typeof approvalsQuery>, @CurrentUser() user: AuthUser) {
    return this.approvals.list(q.status, q.limit, user, q.action);
  }

  /** Umumiy to'rt ko'z so'rovi (roles.grant, admins.create, staff.mfa_reset, takedown.restore ...). */
  @Roles('staff')
  @StepUp(600)
  @Post('approval-requests')
  @ApiZodBody(approvalCreateSchema)
  createApproval(@ZodBody(approvalCreateSchema) body: z.infer<typeof approvalCreateSchema>, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) reply: FastifyReply) {
    void reply.status(202);
    return this.approvals.request(user, body.action, body.payload, body.reason);
  }

  /** Tasdiqlash: so'rovchidan BOSHQA, amal ruxsatiga ega admin, step-up bilan. Tasdiqlangach amal darhol bajariladi. */
  @Roles('staff')
  @StepUp(600)
  @Audit('approval.approve', { entityType: 'approval_request', entityIdParam: 'id' })
  @Post('approval-requests/:id/approve')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiZodBody(decisionBody)
  approve(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(decisionBody) body: z.infer<typeof decisionBody>, @CurrentUser() user: AuthUser) {
    return this.approvals.approve(id, user, body.note);
  }

  @Roles('staff')
  @StepUp(600)
  @Audit('approval.reject', { entityType: 'approval_request', entityIdParam: 'id' })
  @Post('approval-requests/:id/reject')
  @HttpCode(200)
  @ApiZodBody(decisionBody)
  reject(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(decisionBody) body: z.infer<typeof decisionBody>, @CurrentUser() user: AuthUser) {
    return this.approvals.reject(id, user, body.note);
  }

  // ---------- Foydalanuvchilar: blok / ban (tokenlar darhol bekor) ----------

  @RequirePermission('users.block')
  @StepUp(600)
  @Audit('user.block', { entityType: 'user', entityIdParam: 'id' })
  @Post('users/:id/block')
  @HttpCode(204)
  @ApiZodBody(blockBody)
  async blockUser(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(blockBody) _body: z.infer<typeof blockBody>, @CurrentUser() user: AuthUser) {
    if (id === user.id) throw Errors.forbidden('O\'zingizni bloklay olmaysiz', 'FOUR_EYES_SELF');
    await this.usersAdmin.assertNotPrivileged(id, user);
    await this.users.block(id);
  }

  @RequirePermission('users.block')
  @StepUp(600)
  @Audit('user.ban', { entityType: 'user', entityIdParam: 'id' })
  @Post('users/:id/bans')
  @ApiZodBody(banBody)
  async banUser(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(banBody) body: z.infer<typeof banBody>, @CurrentUser() user: AuthUser) {
    if (id === user.id) throw Errors.forbidden('O\'zingizni ban qila olmaysiz', 'FOUR_EYES_SELF');
    await this.usersAdmin.assertNotPrivileged(id, user);
    return this.users.ban(id, { scope: body.scope, reason: body.reason, until: body.until ? new Date(body.until) : null, createdById: user.id });
  }

  /** Xodimning birinchi 2FA omili uchun bir martalik enrolment tokeni (shaxsan topshiriladi, 24 soat). */
  @RequirePermission('admins.manage')
  @StepUp(300)
  @Post('users/:id/mfa-enrolment-token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  issueMfaEnrolmentToken(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return this.auth.issueMfaEnrolmentToken(user, id, req);
  }

  @RequirePermission('audit.read')
  @Get('audit-logs')
  @ApiZodQuery(auditQuery)
  auditLogs(@ZodQuery(auditQuery) q: z.infer<typeof auditQuery>) {
    return this.prisma.auditLog.findMany({
      where: {
        entityType: q.entityType,
        entityId: q.entityId,
        actorUserId: q.actorUserId,
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    });
  }
}
