import { Injectable, OnModuleInit } from '@nestjs/common';
import { PRESALE_ERROR_CODES, PRESALE_RESTORE_APPROVAL_ACTION } from '@zornavo/shared';
import { z } from 'zod';
import { ApprovalService, type ApprovalView } from '../admin/approval.service';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { isRestorable, PresaleRefundService } from './presale-refund.service';

const payloadSchema = z.object({
  purchaseId: z.string().uuid(),
  reason: z.string().min(3).max(500),
});

/**
 * Admin: qaytarilgan presale xaridini qo'lda tiklash — to'rt ko'z (`presale.restore`), chunki artist balansiga pul
 * qaytadi (ledger `refund*` teskari) va kirish qayta ochiladi. Bajarilishi Apple `REFUND_REVERSED` bilan bir xil
 * `PresaleRefundService.restore()` orqali. Asosiy holat: Google Play (qaytarish bekor qilinishini signal qilmaydi) yoki
 * bekor qilingan "qo'lda qaytarish" so'rovi (`manual_required`).
 */
@Injectable()
export class PresaleRestoreApprovalService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalService,
    private readonly refunds: PresaleRefundService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.approvals.register(PRESALE_RESTORE_APPROVAL_ACTION, {
      requestPermission: 'billing.refund',
      approvePermission: 'billing.refund',
      payload: payloadSchema,
      internalOnly: true,
      summary: (r) => `Erta tinglash xaridini tiklash: ${r.entityId}`,
      execute: async (row, approverId) => {
        const body = payloadSchema.parse(row.payload);
        const outcome = await this.refunds.restore(body.purchaseId, {
          source: 'admin',
          reason: body.reason,
          eventAt: new Date(),
          actorUserId: approverId,
          meta: { approvalId: row.id, requestedBy: row.requestedById },
        });
        // Tiklanmagan bo'lsa so'rov `failed` (sabab tasdiqlovchiga ko'rinadi) — jim muvaffaqiyat emas.
        if (outcome !== 'restored') throw new Error(`presale_restore_${outcome}`);
        return { auditMeta: { purchaseId: body.purchaseId, outcome } };
      },
    });
  }

  /** POST /admin/presales/purchases/:id/restore — so'rov (202); boshqa admin tasdiqlagach bajariladi. */
  async request(purchaseId: string, reason: string, user: AuthUser): Promise<ApprovalView> {
    const p = await this.prisma.presalePurchase.findUnique({
      where: { id: purchaseId },
      select: { id: true, provider: true, status: true, refundState: true, paidAt: true },
    });
    if (!p) throw Errors.notFound('Xarid topilmadi', PRESALE_ERROR_CODES.notFound);
    if (!isRestorable(p))
      throw Errors.conflict(PRESALE_ERROR_CODES.notRestorable, "Bu xaridni tiklab bo'lmaydi");
    const approval = await this.approvals.create(PRESALE_RESTORE_APPROVAL_ACTION, user.id, {
      entityType: 'presale_purchase',
      entityId: p.id,
      payload: { purchaseId: p.id, reason },
      reason,
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'presale.restore_requested',
      entityType: 'presale_purchase',
      entityId: p.id,
      meta: { approvalId: approval.id },
    });
    return approval;
  }
}
