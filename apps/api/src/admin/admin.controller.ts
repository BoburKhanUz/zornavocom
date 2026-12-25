import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { APPROVAL_STATUSES, approvalCreateSchema } from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { AuthService } from '../auth/auth.service';
import {
  CurrentUser,
  RequirePermission,
  Roles,
  StepUp,
} from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { requiresFourEyes } from '../settings/settings.registry';
import { SettingsService } from '../settings/settings.service';
import { ApprovalService } from './approval.service';

const settingBody = z.object({ value: z.unknown(), reason: z.string().max(500).optional() });
const approvalsQuery = z.object({
  status: z.enum(APPROVAL_STATUSES).optional(),
  action: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const decisionBody = z
  .object({ note: z.string().max(1000).optional() })
  .nullish()
  .transform((v) => ({ note: v?.note }));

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
    private readonly auth: AuthService,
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
    if (dedicated)
      throw Errors.badRequest(
        'SETTING_DEDICATED_ENDPOINT',
        "Bu sozlama alohida sahifa orqali o'zgartiriladi",
        { endpoint: dedicated },
      );
    if (requiresFourEyes(key)) {
      void reply.status(202);
      return {
        key,
        approvalRequired: true as const,
        approvalRequest: await this.approvals.requestSettingChange(
          key,
          body.value,
          user.id,
          body.reason,
        ),
      };
    }
    return { key, value: await this.settings.set(key, body.value, user.id) };
  }

  // ---------- To'rt ko'z: tasdiq so'rovlari ----------
  // Ro'yxat/qaror: istalgan xodim (2FA), lekin har bir amal uchun ruxsat ApprovalService'da (handler.approvePermission).

  @Roles('staff')
  @Get('approval-requests')
  @ApiZodQuery(approvalsQuery)
  listApprovals(
    @ZodQuery(approvalsQuery) q: z.infer<typeof approvalsQuery>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvals.list(q.status, q.limit, user, q.action);
  }

  /**
   * I-2: yagona super admin bootstrap holati. `active` — chaqiruvchi yagona faol super admin va `admins.create` /
   * `roles.grant` ni tasdiqlay oladigan boshqa xodim yo'q: o'z so'rovini step-up bilan tasdiqlashi mumkin (audit `approval.bootstrap`).
   */
  @Roles('staff')
  @Get('approval-requests/bootstrap')
  @Header('Cache-Control', 'no-store')
  bootstrapStatus(@CurrentUser() user: AuthUser) {
    return this.approvals.bootstrapStatus(user);
  }

  /** Umumiy to'rt ko'z so'rovi (roles.grant, admins.create, staff.mfa_reset, takedown.restore ...). */
  @Roles('staff')
  @StepUp(600)
  @Post('approval-requests')
  @ApiZodBody(approvalCreateSchema)
  createApproval(
    @ZodBody(approvalCreateSchema) body: z.infer<typeof approvalCreateSchema>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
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
  approve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(decisionBody) body: z.infer<typeof decisionBody>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvals.approve(id, user, body.note);
  }

  @Roles('staff')
  @StepUp(600)
  @Audit('approval.reject', { entityType: 'approval_request', entityIdParam: 'id' })
  @Post('approval-requests/:id/reject')
  @HttpCode(200)
  @ApiZodBody(decisionBody)
  reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(decisionBody) body: z.infer<typeof decisionBody>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvals.reject(id, user, body.note);
  }

  // Blok / ban — `POST /admin/users/:id/ban|unban` (users-admin.controller). Eski `users/:id/block`, `users/:id/bans`,
  // `audit-logs` (→ `GET /admin/audit`) va `admin/billing/payments*` (→ `/admin/transactions`, `/admin/payments/:id/refund`)
  // marshrutlari W35 da olib tashlandi: hech bir klient ishlatmasdi.

  /** Xodimning birinchi 2FA omili uchun bir martalik enrolment tokeni (shaxsan topshiriladi, 24 soat). */
  @RequirePermission('admins.manage')
  @StepUp(300)
  @Post('users/:id/mfa-enrolment-token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  issueMfaEnrolmentToken(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.issueMfaEnrolmentToken(user, id, req);
  }
}
