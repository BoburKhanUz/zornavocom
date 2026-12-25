import { Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminPayoutRequestApproveSchema,
  adminPayoutRequestDetailSchema,
  adminPayoutRequestMarkPaidSchema,
  adminPayoutRequestQuerySchema,
  adminPayoutRequestReasonSchema,
  adminPayoutRequestSchema,
} from '@zornavo/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { CurrentUser, RequirePermission, StepUp } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { PayoutRequestsService } from './payout-requests.service';

/**
 * I-1: "Pul yechish so'rovlari" — studio chiqarib olish so'rovlarini ko'rib chiqish (docs/PAYOUTS.md).
 * Ruxsat `payouts.execute`; har qaror step-up; tasdiq — to'rt ko'z (`payouts.request`, boshqa admin).
 */
@ApiTags('admin-payout-requests')
@ApiBearerAuth()
@RequirePermission('payouts.execute')
@Controller('admin/payout-requests')
export class AdminPayoutRequestsController {
  constructor(private readonly service: PayoutRequestsService) {}

  @Get()
  @ApiZodQuery(adminPayoutRequestQuerySchema)
  @ApiZodResponse(z.array(adminPayoutRequestSchema))
  list(@ZodQuery(adminPayoutRequestQuerySchema) q: z.infer<typeof adminPayoutRequestQuerySchema>) {
    return this.service.list(q);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiZodResponse(adminPayoutRequestDetailSchema)
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.detail(id);
  }

  /** To'rt ko'z so'rovi yaratadi (202); to'lov boshqa admin `POST /admin/approval-requests/:id/approve` qilganda yaratiladi. */
  @StepUp(600)
  @Audit('payout_request.approve.request', { entityType: 'payout_request', entityIdParam: 'id' })
  @Post(':id/approve')
  @ApiZodBody(adminPayoutRequestApproveSchema)
  async approve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(adminPayoutRequestApproveSchema) b: z.infer<typeof adminPayoutRequestApproveSchema>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.service.requestApproval(id, user, b.note),
    };
  }

  @StepUp(600)
  @Post(':id/mark-paid')
  @HttpCode(200)
  @ApiZodBody(adminPayoutRequestMarkPaidSchema)
  @ApiZodResponse(adminPayoutRequestDetailSchema)
  markPaid(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(adminPayoutRequestMarkPaidSchema) b: z.infer<typeof adminPayoutRequestMarkPaidSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.markPaid(id, b.externalRef, user);
  }

  @StepUp(600)
  @Post(':id/mark-failed')
  @HttpCode(200)
  @ApiZodBody(adminPayoutRequestReasonSchema)
  @ApiZodResponse(adminPayoutRequestDetailSchema)
  markFailed(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(adminPayoutRequestReasonSchema) b: z.infer<typeof adminPayoutRequestReasonSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.markFailed(id, b.reason, user);
  }

  @StepUp(600)
  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodBody(adminPayoutRequestReasonSchema)
  @ApiZodResponse(adminPayoutRequestDetailSchema)
  reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(adminPayoutRequestReasonSchema) b: z.infer<typeof adminPayoutRequestReasonSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.reject(id, b.reason, user);
  }
}
