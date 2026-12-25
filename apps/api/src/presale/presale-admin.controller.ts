import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import {
  presaleAdminItemSchema,
  presaleAdminListQuerySchema,
  presaleCancelSchema,
  presaleModerationDecisionSchema,
  presalePagedSchema,
  presalePurchaseAdminItemSchema,
  presalePurchaseListQuerySchema,
  presaleRefundRequestSchema,
  presaleRestoreRequestSchema,
  approvalRequestSchema,
  presaleSalesDashboardSchema,
  presaleStudioViewSchema,
  type PresaleModerationDecision,
  type PresalePurchaseAdminItem,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { CurrentUser, RequirePermission, StepUp } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { PresaleJobsService } from './presale-jobs.service';
import { PresaleRefundService } from './presale-refund.service';
import { PresaleRestoreApprovalService } from './presale-restore-approval.service';
import { PresaleService } from './presale.service';

const uuidPipe = () => new ParseUUIDPipe();
const uzs = (minor: bigint) => Number(minor / 100n);

/** Admin: erta tinglash moderatsiyasi, bekor qilish, xaridlar ro'yxati va qaytarish. */
@ApiTags('admin-presale')
@ApiBearerAuth()
@Controller('admin/presales')
export class PresaleAdminController {
  constructor(
    private readonly presales: PresaleService,
    private readonly jobs: PresaleJobsService,
    private readonly refunds: PresaleRefundService,
    private readonly restores: PresaleRestoreApprovalService,
    private readonly prisma: PrismaService,
  ) {}

  @RequirePermission('moderation.review')
  @Get()
  @ApiZodQuery(presaleAdminListQuerySchema)
  @ApiZodResponse(presalePagedSchema(presaleAdminItemSchema))
  list(@ZodQuery(presaleAdminListQuerySchema) q: z.infer<typeof presaleAdminListQuerySchema>) {
    return this.presales.adminList(q);
  }

  @RequirePermission('billing.read')
  @Get('purchases')
  @ApiZodQuery(presalePurchaseListQuerySchema)
  @ApiZodResponse(presalePagedSchema(presalePurchaseAdminItemSchema))
  async purchases(
    @ZodQuery(presalePurchaseListQuerySchema) q: z.infer<typeof presalePurchaseListQuerySchema>,
  ): Promise<{ items: PresalePurchaseAdminItem[]; nextCursor: string | null }> {
    const where: Prisma.PresalePurchaseWhereInput = {
      ...(q.presaleId ? { presaleId: q.presaleId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.refundState ? { refundState: q.refundState } : {}),
    };
    const rows = await this.prisma.presalePurchase.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      include: {
        user: { select: { displayName: true, phone: true } },
        presale: { select: { album: { select: { title: true } } } },
        payment: {
          select: {
            fiscalReceipts: { where: { type: 'sale' }, select: { status: true }, take: 1 },
          },
        },
      },
    });
    const page = rows.slice(0, q.limit);
    // Telefon raqami maskalanadi (oxirgi 4 raqam) — admin ro'yxatida to'liq PII ko'rsatilmaydi.
    const mask = (phone: string | null | undefined) => (phone ? `•••${phone.slice(-4)}` : '');
    return {
      items: page.map((r) => ({
        id: r.id,
        presaleId: r.presaleId,
        albumTitle: r.presale.album.title,
        userId: r.userId,
        userDisplay: [r.user?.displayName, mask(r.user?.phone)].filter(Boolean).join(' '),
        amountUzs: uzs(r.amountMinor),
        payMoreUzs: uzs(r.payMoreMinor),
        provider: r.provider as PresalePurchaseAdminItem['provider'],
        status: r.status,
        refundState: r.refundState,
        supporterNumber: r.supporterNumber,
        paymentId: r.paymentId,
        fiscalReceiptStatus: r.payment?.fiscalReceipts[0]?.status ?? null,
        paidAt: r.paidAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
    };
  }

  @RequirePermission('moderation.review')
  @Get(':id')
  @ApiZodResponse(presaleAdminItemSchema.extend({ dashboard: presaleSalesDashboardSchema }))
  detail(@Param('id', uuidPipe()) id: string) {
    return this.presales.adminDetail(id);
  }

  @RequirePermission('moderation.review')
  @Post(':id/decision')
  @HttpCode(200)
  @Audit('presale.moderate', { entityType: 'presale', entityIdParam: 'id' })
  @ApiZodBody(presaleModerationDecisionSchema)
  @ApiZodResponse(presaleStudioViewSchema)
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleModerationDecisionSchema) body: PresaleModerationDecision,
  ) {
    return this.presales.moderate(user, id, body);
  }

  @RequirePermission('moderation.review')
  @StepUp(300)
  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodBody(presaleCancelSchema)
  @ApiZodResponse(presaleStudioViewSchema)
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleCancelSchema) body: z.infer<typeof presaleCancelSchema>,
  ) {
    await this.jobs.cancel(user, id, body.reason);
    return this.presales.adminDetail(id);
  }

  @RequirePermission('billing.refund')
  @StepUp(300)
  @Post('purchases/:purchaseId/refund')
  @HttpCode(200)
  @Audit('presale.refund', { entityType: 'presale_purchase', entityIdParam: 'purchaseId' })
  @ApiZodBody(presaleRefundRequestSchema)
  @ApiZodResponse(
    z.object({ outcome: z.enum(['refunded', 'pending', 'manual_required', 'skipped']) }),
  )
  async refund(
    @CurrentUser() user: AuthUser,
    @Param('purchaseId', uuidPipe()) purchaseId: string,
    @ZodBody(presaleRefundRequestSchema) body: z.infer<typeof presaleRefundRequestSchema>,
    @Req() req: FastifyRequest,
  ) {
    const m = requestMeta(req);
    return {
      outcome: await this.refunds.refund(purchaseId, body.reason, {
        userId: user.id,
        ip: m.ip,
        userAgent: m.userAgent,
      }),
    };
  }

  @RequirePermission('billing.refund')
  @StepUp(300)
  @Post('purchases/:purchaseId/mark-refunded')
  @HttpCode(200)
  @Audit('presale.refund.manual', { entityType: 'presale_purchase', entityIdParam: 'purchaseId' })
  @ApiZodResponse(z.object({ ok: z.literal(true) }))
  async markRefunded(@Param('purchaseId', uuidPipe()) purchaseId: string) {
    await this.refunds.markManualRefunded(purchaseId);
    return { ok: true as const };
  }

  /**
   * Qaytarilgan xaridni tiklash — to'rt ko'z (`presale.restore`): 202 + so'rov; boshqa admin
   * `POST /admin/approval-requests/:id/approve` qilganda `PresaleRefundService.restore()` (Apple REFUND_REVERSED bilan bir xil).
   */
  @RequirePermission('billing.refund')
  @StepUp(300)
  @Post('purchases/:purchaseId/restore')
  @Audit('presale.restore.request', { entityType: 'presale_purchase', entityIdParam: 'purchaseId' })
  @ApiZodBody(presaleRestoreRequestSchema)
  @ApiZodResponse(
    z.object({ approvalRequired: z.literal(true), approvalRequest: approvalRequestSchema }),
  )
  async restore(
    @CurrentUser() user: AuthUser,
    @Param('purchaseId', uuidPipe()) purchaseId: string,
    @ZodBody(presaleRestoreRequestSchema) body: z.infer<typeof presaleRestoreRequestSchema>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.restores.request(purchaseId, body.reason, user),
    };
  }
}
