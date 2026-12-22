import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { adminPaymentListQuerySchema, adminPaymentListSchema, adminRefundRequestSchema, refundViewSchema, type AdminRefundRequest } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, RequirePermission, StepUp } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodQuery, ApiZodResponse, ZodBody, ZodQuery } from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import { requestMeta } from '../common/http/request-meta';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { minorToNumber } from './core/money';
import { BillingRefundService } from './refund.service';
import { paymentView } from './views';

const uuidParam = new ZodValidationPipe(z.string().uuid());

/** Admin: to'lovlar ro'yxati va qaytarish. `billing.read` / `billing.refund` + 2FA (RequirePermission), qaytarish — step-up. */
@ApiTags('admin-billing')
@ApiBearerAuth()
@Controller('admin/billing')
export class BillingAdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: BillingRefundService,
  ) {}

  @Get('payments')
  @RequirePermission('billing.read')
  @ApiZodQuery(adminPaymentListQuerySchema)
  @ApiZodResponse(adminPaymentListSchema)
  async payments(@ZodQuery(adminPaymentListQuerySchema) q: z.infer<typeof adminPaymentListQuerySchema>) {
    const rows = await this.prisma.payment.findMany({
      where: { status: q.status, provider: q.provider, userId: q.userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      include: { subscription: { select: { plan: { select: { code: true } } } }, fiscalReceipts: true },
    });
    return {
      items: rows.slice(0, q.limit).map((p) => ({ ...paymentView(p), userId: p.userId, orderRef: p.orderRef, providerTransactionId: p.providerTransactionId })),
      nextCursor: rows.length > q.limit ? rows[q.limit - 1].id : null,
    };
  }

  @Get('payments/:id')
  @RequirePermission('billing.read')
  async payment(@Param('id', uuidParam) id: string) {
    const p = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        subscription: { select: { id: true, status: true, plan: { select: { code: true } } } },
        fiscalReceipts: true,
        refunds: { orderBy: { createdAt: 'desc' } },
        providerTransactions: { orderBy: { createdAt: 'asc' } },
        events: { orderBy: { createdAt: 'asc' }, select: { id: true, eventType: true, signatureValid: true, error: true, createdAt: true, processedAt: true } },
      },
    });
    if (!p) throw Errors.notFound('To\'lov topilmadi');
    return {
      ...paymentView(p),
      userId: p.userId,
      orderRef: p.orderRef,
      providerTransactionId: p.providerTransactionId,
      subscription: p.subscription,
      refunds: p.refunds.map((r) => ({ id: r.id, amountMinor: minorToNumber(r.amountMinor), status: r.status, reason: r.reason, providerRefundId: r.providerRefundId, createdAt: r.createdAt.toISOString() })),
      providerTransactions: p.providerTransactions.map((t) => ({ id: t.id, providerTransactionId: t.providerTransactionId, state: t.state, reason: t.reason, createTime: t.createTime, performTime: t.performTime, cancelTime: t.cancelTime })),
      fiscalReceipts: p.fiscalReceipts.map((f) => ({ id: f.id, type: f.type, status: f.status, fiscalSign: f.fiscalSign, qrCodeUrl: f.qrCodeUrl, issuedAt: f.issuedAt })),
      events: p.events,
    };
  }

  @Post('payments/:id/refunds')
  @HttpCode(200)
  @RequirePermission('billing.refund')
  @StepUp(600)
  @ApiZodBody(adminRefundRequestSchema)
  @ApiZodResponse(refundViewSchema)
  refund(@CurrentUser() user: AuthUser, @Param('id', uuidParam) id: string, @ZodBody(adminRefundRequestSchema) body: AdminRefundRequest, @Req() req: FastifyRequest) {
    const meta = requestMeta(req);
    return this.refunds.refund(id, BigInt(body.amountMinor), body.reason, { userId: user.id, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId });
  }
}
