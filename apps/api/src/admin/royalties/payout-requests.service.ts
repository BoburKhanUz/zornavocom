import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  Prisma,
  type ApprovalRequest,
  type LedgerEntryType,
  type PayoutRequestStatus,
} from '@prisma/client';
import {
  OPEN_PAYOUT_REQUEST_STATUSES,
  PAYOUT_REQUEST_APPROVAL_ACTION,
  PAYOUT_REQUEST_ERROR_CODES,
  type AdminPayoutRequest,
  type AdminPayoutRequestDetail,
  type AdminPayoutRequestQuery,
} from '@zornavo/shared';
import { z } from 'zod';
import { ApprovalService } from '../approval.service';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AVAILABLE_TYPES } from '../../royalty/royalty-ledger.service';

const approvalPayload = z.object({
  payoutRequestId: z.string().uuid(),
  amountMinor: z.string().regex(/^\d+$/),
  holderName: z.string().max(200),
});

const include = {
  artist: { select: { name: true } },
  label: { select: { name: true } },
  payoutAccount: true,
  payouts: { orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.PayoutRequestInclude;
type Row = Prisma.PayoutRequestGetPayload<{ include: typeof include }>;
type Tx = Prisma.TransactionClient;

/** Egasi bo'yicha qulf: studio so'rovi yaratish va admin qarorlari ketma-ket (studio-revenue.service bilan bir xil kalit). */
export const holderLockKey = (holderType: string, holderId: string) =>
  `payout:${holderType}:${holderId}`;
/** To'lov paketi eksporti qulfi (royalty-ledger.service `createPayoutBatch`); studio so'rovi uni shared rejimda oladi. */
export const PAYOUT_EXPORT_LOCK = 'zornavo:payout-export';

const amountUzs = (minor: bigint) => Number(minor) / 100;

/**
 * I-1: studio chiqarib olish so'rovlari (payout_requests) — admin navbati. Model va invariantlar: docs/PAYOUTS.md.
 *
 *   so'rov (studio)  → `payout_hold` (−X), status `pending`
 *   tasdiq (to'rt ko'z `payouts.request`) → `payouts` (processing, aynan X, payout_request_id), status `processing`
 *   to'landi          → `payout_hold_reversal` (+X) + `payout` (−X) bitta tranzaksiyada, status `paid`
 *   to'lov xatosi     → `payout_hold_reversal` (+X), status `failed`
 *   rad etish         → `payout_hold_reversal` (+X), status `rejected` (sabab + bildirishnoma)
 *
 * Paket eksporti (`createPayoutBatch`) ochiq hold'larni to'lamaydi (ular `available` dan allaqachon ayirilgan) va
 * so'rovga bog'langan `processing` to'lovlarni "jarayondagi" summaga qo'shmaydi (aks holda ikki marta ayiriladi).
 * Barcha holat o'tishlari `updateMany(where status=...)` bilan atomar; DB: (payout_request_id) WHERE status IN
 * (processing, paid) unikal, ledger (payout_request_id, type) unikal — parallel tasdiq/belgilash ikki marta to'lamaydi.
 */
@Injectable()
export class PayoutRequestsService implements OnModuleInit {
  private readonly logger = new Logger(PayoutRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.approvals.register(PAYOUT_REQUEST_APPROVAL_ACTION, {
      requestPermission: 'payouts.execute',
      approvePermission: 'payouts.execute',
      payload: approvalPayload,
      internalOnly: true,
      summary: (r) => {
        const p = r.payload as Partial<z.infer<typeof approvalPayload>>;
        return `Pul yechish: ${p.holderName ?? r.entityId} — ${p.amountMinor ? formatSom(BigInt(p.amountMinor)) : '?'} so'm`;
      },
      beforeApprove: async (row, approverId) => {
        const pr = await this.prisma.payoutRequest.findUnique({
          where: { id: row.entityId ?? '' },
        });
        if (!pr) throw Errors.notFound("So'rov topilmadi");
        await this.assertNotSelf(pr, approverId);
      },
      execute: async (row, approverId) => ({
        auditMeta: await this.executeApproval(row, approverId),
      }),
    });
  }

  // ------------------------------------------------------------ o'qish

  async list(q: AdminPayoutRequestQuery): Promise<AdminPayoutRequest[]> {
    const status: Prisma.PayoutRequestWhereInput['status'] =
      q.status === 'all'
        ? undefined
        : q.status === 'open'
          ? { in: [...OPEN_PAYOUT_REQUEST_STATUSES] }
          : (q.status as PayoutRequestStatus);
    const rows = await this.prisma.payoutRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(q.holderType ? { holderType: q.holderType } : {}),
      },
      include,
      // Ochiq navbat — eng eskisi birinchi (FIFO); tarix — eng yangisi birinchi.
      orderBy: { createdAt: q.status === 'open' || q.status === 'pending' ? 'asc' : 'desc' },
      take: q.limit,
    });
    return this.views(rows);
  }

  async detail(id: string): Promise<AdminPayoutRequestDetail> {
    const row = await this.prisma.payoutRequest.findUnique({ where: { id }, include });
    if (!row) throw Errors.notFound("So'rov topilmadi");
    const [view] = await this.views([row]);
    const hw = holderWhere(row);
    const [ledger, inflight, open, requests, payouts] = await Promise.all([
      this.prisma.ledgerEntry.groupBy({ by: ['type'], where: hw, _sum: { amountMinor: true } }),
      this.prisma.payout.aggregate({
        where: { ...hw, status: 'processing', payoutRequestId: null },
        _sum: { amountMinor: true },
      }),
      this.prisma.payoutRequest.aggregate({
        where: { ...hw, status: { in: [...OPEN_PAYOUT_REQUEST_STATUSES] } },
        _sum: { amountMinor: true },
      }),
      this.prisma.payoutRequest.findMany({
        where: { ...hw, id: { not: id } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.payout.findMany({
        where: { ...hw, OR: [{ payoutRequestId: null }, { payoutRequestId: { not: id } }] },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);
    const sum = (types: LedgerEntryType[]) =>
      ledger
        .filter((g) => types.includes(g.type))
        .reduce((a, g) => a + (g._sum.amountMinor ?? 0n), 0n);
    const abs = (v: bigint) => (v < 0n ? -v : v);
    const held =
      abs(sum(['royalty_hold'])) -
      abs(sum(['royalty_release'])) -
      abs(sum(['royalty_hold_forfeit']));
    const history = [
      ...requests.map((r) => ({
        kind: 'request' as const,
        id: r.id,
        amountMinor: r.amountMinor.toString(),
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        externalRef: null,
      })),
      ...payouts.map((p) => ({
        kind: 'payout' as const,
        id: p.id,
        amountMinor: p.amountMinor.toString(),
        status: p.status,
        createdAt: p.createdAt.toISOString(),
        externalRef: p.externalRef,
      })),
    ]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
    return {
      ...view,
      balance: {
        availableMinor: sum(AVAILABLE_TYPES).toString(),
        heldMinor: (held < 0n ? 0n : held).toString(),
        inFlightMinor: (inflight._sum.amountMinor ?? 0n).toString(),
        openRequestsMinor: (open._sum.amountMinor ?? 0n).toString(),
      },
      history,
    };
  }

  private async views(rows: Row[]): Promise<AdminPayoutRequest[]> {
    const userIds = [
      ...new Set(
        rows.flatMap((r) => [r.requestedByUserId, r.reviewedById].filter((x): x is string => !!x)),
      ),
    ];
    const approvals = rows.length
      ? await this.prisma.approvalRequest.findMany({
          where: {
            actionType: PAYOUT_REQUEST_APPROVAL_ACTION,
            entityId: { in: rows.map((r) => r.id) },
            status: 'pending',
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    approvals.forEach((a) => userIds.push(a.requestedById));
    const users = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: [...new Set(userIds)] } },
          select: { id: true, displayName: true },
        })
      ).map((u) => [u.id, u.displayName]),
    );
    return rows.map((r) => {
      const payout =
        r.payouts.find((p) => p.status === 'processing' || p.status === 'paid') ??
        r.payouts[0] ??
        null;
      const ap = approvals.find((a) => a.entityId === r.id);
      return {
        id: r.id,
        holderType: r.holderType,
        holderId: (r.artistId ?? r.labelId)!,
        holderName: r.artist?.name ?? r.label?.name ?? '—',
        amountMinor: r.amountMinor.toString(),
        currency: r.currency,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        requestedBy: {
          id: r.requestedByUserId,
          displayName: users.get(r.requestedByUserId) ?? '—',
        },
        account: {
          id: r.payoutAccount.id,
          type: r.payoutAccount.type,
          accountMasked: r.payoutAccount.displayMask,
          accountHolderName: r.payoutAccount.holderName,
          bankName: r.payoutAccount.bankName,
          status: r.payoutAccount.status,
          current: r.payoutAccount.isDefault && !r.payoutAccount.deletedAt,
        },
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        reviewedBy: r.reviewedById
          ? { id: r.reviewedById, displayName: users.get(r.reviewedById) ?? '—' }
          : null,
        rejectionReason: r.rejectionReason,
        payout: payout
          ? {
              id: payout.id,
              status: payout.status,
              amountMinor: payout.amountMinor.toString(),
              externalRef: payout.externalRef,
              failureReason: payout.failureReason,
              paidAt: payout.paidAt?.toISOString() ?? null,
              createdAt: payout.createdAt.toISOString(),
            }
          : null,
        pendingApproval: ap
          ? {
              id: ap.id,
              requestedBy: ap.requestedById,
              requestedByName: users.get(ap.requestedById) ?? '—',
              requestedAt: ap.createdAt.toISOString(),
            }
          : null,
      };
    });
  }

  // ------------------------------------------------------------ qarorlar

  /** To'rt ko'z so'rovi: boshqa admin (`payouts.execute`) tasdiqlagach to'lov yaratiladi. */
  async requestApproval(id: string, actor: AuthUser, note?: string) {
    const pr = await this.prisma.payoutRequest.findUnique({
      where: { id },
      include: {
        payoutAccount: true,
        artist: { select: { name: true } },
        label: { select: { name: true } },
      },
    });
    if (!pr) throw Errors.notFound("So'rov topilmadi");
    if (pr.status !== 'pending' && pr.status !== 'approved')
      throw Errors.conflict(
        PAYOUT_REQUEST_ERROR_CODES.notPending,
        "So'rov allaqachon ko'rib chiqilgan",
      );
    await this.assertNotSelf(pr, actor.id);
    assertAccountUsable(pr.payoutAccount);
    return this.approvals.create(PAYOUT_REQUEST_APPROVAL_ACTION, actor.id, {
      entityType: 'payout_request',
      entityId: pr.id,
      reason: note ?? null,
      payload: {
        payoutRequestId: pr.id,
        amountMinor: pr.amountMinor.toString(),
        holderName: pr.artist?.name ?? pr.label?.name ?? '',
      },
    });
  }

  /** To'rt ko'z ijrochisi: so'rov `processing`, aynan so'ralgan summaga to'lov (hold o'zgarmaydi — to'langanda yopiladi). */
  async executeApproval(
    row: ApprovalRequest,
    approverId: string,
  ): Promise<{ payoutRequestId: string; payoutId: string; amountMinor: string }> {
    const id = row.entityId ?? '';
    const out = await this.prisma.$transaction(async (tx) => {
      const pr = await this.lockRequest(tx, id);
      if (pr.status !== 'pending' && pr.status !== 'approved')
        throw new Error(`${PAYOUT_REQUEST_ERROR_CODES.notPending}: ${pr.status}`);
      if (pr.amountMinor.toString() !== (row.payload as { amountMinor?: string }).amountMinor)
        throw new Error("Summa tasdiq so'rovidagidan farq qiladi");
      const account = await tx.payoutAccount.findUniqueOrThrow({
        where: { id: pr.payoutAccountId },
      });
      assertAccountUsable(account);
      const moved = await tx.payoutRequest.updateMany({
        where: { id, status: { in: ['pending', 'approved'] } },
        data: { status: 'processing', reviewedById: approverId, reviewedAt: new Date() },
      });
      if (moved.count !== 1) throw new Error(PAYOUT_REQUEST_ERROR_CODES.notPending);
      const payout = await tx.payout.create({
        data: {
          payoutRequestId: pr.id,
          holderType: pr.holderType,
          artistId: pr.artistId,
          labelId: pr.labelId,
          payoutAccountId: pr.payoutAccountId,
          amountMinor: pr.amountMinor,
          netAmountMinor: pr.amountMinor,
          currency: pr.currency,
          status: 'processing',
          createdById: approverId,
        },
      });
      return { pr, payout };
    });
    await this.notify(out.pr.id, 'approved');
    return {
      payoutRequestId: out.pr.id,
      payoutId: out.payout.id,
      amountMinor: out.payout.amountMinor.toString(),
    };
  }

  /** Bank o'tkazmasi bajarildi: hold yopiladi (+X) va to'lov yoziladi (−X) — balans o'zgarmaydi, ochiq hold qolmaydi. */
  async markPaid(id: string, externalRef: string, actor: AuthUser) {
    await this.assertNotSelfById(id, actor.id);
    const r = await this.prisma.$transaction(async (tx) => {
      const pr = await this.lockRequest(tx, id);
      if (pr.status !== 'processing')
        throw Errors.conflict(PAYOUT_REQUEST_ERROR_CODES.notProcessing, "To'lov jarayonda emas");
      const payout = await tx.payout.findFirst({
        where: { payoutRequestId: id, status: 'processing' },
      });
      if (!payout)
        throw Errors.conflict(PAYOUT_REQUEST_ERROR_CODES.notProcessing, "To'lov jarayonda emas");
      const now = new Date();
      const moved = await tx.payout.updateMany({
        where: { id: payout.id, status: 'processing' },
        data: { status: 'paid', paidAt: now, externalRef },
      });
      if (moved.count !== 1)
        throw Errors.conflict(PAYOUT_REQUEST_ERROR_CODES.notProcessing, "To'lov jarayonda emas");
      const holder = {
        holderType: pr.holderType,
        artistId: pr.artistId,
        labelId: pr.labelId,
        createdById: actor.id,
      };
      await tx.ledgerEntry.create({
        data: {
          ...holder,
          type: 'payout_hold_reversal',
          amountMinor: pr.amountMinor,
          payoutRequestId: pr.id,
          note: `To'landi: ${externalRef}`.slice(0, 500),
        },
      });
      await tx.ledgerEntry.create({
        data: {
          ...holder,
          type: 'payout',
          amountMinor: -payout.amountMinor,
          payoutId: payout.id,
          note: externalRef.slice(0, 500),
        },
      });
      await tx.payoutRequest.update({ where: { id }, data: { status: 'paid' } });
      return { pr, payout };
    });
    await this.audit.log({
      actorUserId: actor.id,
      action: 'payout_request.mark_paid',
      entityType: 'payout_request',
      entityId: id,
      meta: { payoutId: r.payout.id, amountMinor: r.pr.amountMinor.toString(), externalRef },
    });
    await this.notify(id, 'paid', { reference: externalRef });
    return this.detail(id);
  }

  /** Bank to'lovni qaytardi: to'lov `failed`, hold qaytariladi (+X) — artist yangi so'rov yuborishi mumkin. */
  async markFailed(id: string, reason: string, actor: AuthUser) {
    await this.assertNotSelfById(id, actor.id);
    const r = await this.prisma.$transaction(async (tx) => {
      const pr = await this.lockRequest(tx, id);
      if (pr.status !== 'processing')
        throw Errors.conflict(PAYOUT_REQUEST_ERROR_CODES.notProcessing, "To'lov jarayonda emas");
      const failed = await tx.payout.updateMany({
        where: { payoutRequestId: id, status: 'processing' },
        data: { status: 'failed', failureReason: reason },
      });
      if (failed.count !== 1)
        throw Errors.conflict(PAYOUT_REQUEST_ERROR_CODES.notProcessing, "To'lov jarayonda emas");
      await tx.ledgerEntry.create({
        data: {
          holderType: pr.holderType,
          artistId: pr.artistId,
          labelId: pr.labelId,
          createdById: actor.id,
          type: 'payout_hold_reversal',
          amountMinor: pr.amountMinor,
          payoutRequestId: pr.id,
          note: `To'lov xatosi: ${reason}`.slice(0, 500),
        },
      });
      await tx.payoutRequest.update({
        where: { id },
        data: { status: 'failed', rejectionReason: reason },
      });
      return pr;
    });
    await this.audit.log({
      actorUserId: actor.id,
      action: 'payout_request.mark_failed',
      entityType: 'payout_request',
      entityId: id,
      meta: { amountMinor: r.amountMinor.toString(), reason },
    });
    await this.notify(id, 'failed', { reason });
    return this.detail(id);
  }

  /** Rad etish: hold qaytariladi (+X), ochiq to'rt ko'z so'rovi bekor qilinadi, egasiga in-app + email. */
  async reject(id: string, reason: string, actor: AuthUser) {
    await this.assertNotSelfById(id, actor.id);
    const r = await this.prisma.$transaction(async (tx) => {
      const pr = await this.lockRequest(tx, id);
      const moved = await tx.payoutRequest.updateMany({
        where: { id, status: { in: ['pending', 'approved'] } },
        data: {
          status: 'rejected',
          reviewedById: actor.id,
          reviewedAt: new Date(),
          rejectionReason: reason,
        },
      });
      if (moved.count !== 1)
        throw Errors.conflict(
          PAYOUT_REQUEST_ERROR_CODES.notPending,
          "So'rov allaqachon ko'rib chiqilgan",
        );
      await tx.ledgerEntry.create({
        data: {
          holderType: pr.holderType,
          artistId: pr.artistId,
          labelId: pr.labelId,
          createdById: actor.id,
          type: 'payout_hold_reversal',
          amountMinor: pr.amountMinor,
          payoutRequestId: pr.id,
          note: `Rad etildi: ${reason}`.slice(0, 500),
        },
      });
      // Ochiq to'rt ko'z so'rovi endi ma'nosiz — muddati o'tgan deb yopiladi (tasdiqlansa ham ijro 409 bo'lardi).
      await tx.approvalRequest.updateMany({
        where: { actionType: PAYOUT_REQUEST_APPROVAL_ACTION, entityId: id, status: 'pending' },
        data: { status: 'expired', decisionNote: 'payout_request_rejected' },
      });
      return pr;
    });
    await this.audit.log({
      actorUserId: actor.id,
      action: 'payout_request.reject',
      entityType: 'payout_request',
      entityId: id,
      meta: { amountMinor: r.amountMinor.toString(), reason },
    });
    await this.notify(id, 'rejected', { reason });
    return this.detail(id);
  }

  // ------------------------------------------------------------ yordamchilar

  /** So'rov qatorini egasi qulfi ostida o'qish (studio `requestPayout` bilan bir xil kalit) + `FOR UPDATE`. */
  private async lockRequest(tx: Tx, id: string) {
    const head = await tx.payoutRequest.findUnique({
      where: { id },
      select: { holderType: true, artistId: true, labelId: true },
    });
    if (!head) throw Errors.notFound("So'rov topilmadi");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${holderLockKey(head.holderType, (head.artistId ?? head.labelId)!)}))`;
    await tx.$queryRaw`SELECT id FROM payout_requests WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.payoutRequest.findUniqueOrThrow({ where: { id } });
  }

  /** So'rovchi foydalanuvchi yoki shu artist/leybl a'zosi bo'lgan xodim qaror qabul qila olmaydi. */
  private async assertNotSelf(
    pr: { requestedByUserId: string; artistId: string | null; labelId: string | null },
    userId: string,
  ) {
    const member = pr.artistId
      ? await this.prisma.artistMember.count({ where: { artistId: pr.artistId, userId } })
      : pr.labelId
        ? await this.prisma.labelMember.count({ where: { labelId: pr.labelId, userId } })
        : 0;
    if (pr.requestedByUserId === userId || member > 0)
      throw Errors.forbidden(
        "O'zingizga tegishli so'rov bo'yicha qaror qabul qila olmaysiz",
        PAYOUT_REQUEST_ERROR_CODES.self,
      );
  }

  private async assertNotSelfById(id: string, userId: string) {
    const pr = await this.prisma.payoutRequest.findUnique({ where: { id } });
    if (!pr) throw Errors.notFound("So'rov topilmadi");
    await this.assertNotSelf(pr, userId);
  }

  /** Egalar (owner; bo'lmasa barcha a'zolar) — in-app + email (foydalanuvchi sozlamalari bo'yicha). Xato qarorni buzmaydi. */
  private async notify(
    id: string,
    kind: 'approved' | 'paid' | 'rejected' | 'failed',
    extra: Record<string, string> = {},
  ): Promise<void> {
    try {
      const pr = await this.prisma.payoutRequest.findUniqueOrThrow({
        where: { id },
        include: {
          artist: { select: { name: true } },
          label: { select: { name: true } },
          payoutAccount: { select: { displayMask: true } },
        },
      });
      const members = pr.artistId
        ? await this.prisma.artistMember.findMany({
            where: { artistId: pr.artistId },
            select: { userId: true, role: true },
          })
        : await this.prisma.labelMember.findMany({
            where: { labelId: pr.labelId ?? '' },
            select: { userId: true, role: true },
          });
      const owners = members.filter((m) => m.role === 'owner');
      const userIds = new Set((owners.length ? owners : members).map((m) => m.userId));
      userIds.add(pr.requestedByUserId);
      for (const userId of userIds) {
        await this.notifications.notify(userId, {
          type: 'payout',
          titleKey: `notifications.payout_request_${kind}`,
          params: {
            amount: amountUzs(pr.amountMinor),
            holder: pr.artist?.name ?? pr.label?.name ?? '',
            account: pr.payoutAccount.displayMask,
            ...extra,
          },
          data: {
            route: '/revenue',
            studio: pr.holderType,
            payoutRequestId: pr.id,
            status: pr.status,
          },
          dedupeKey: `payout-request:${pr.id}:${kind}:${userId}`,
        });
      }
    } catch (err) {
      this.logger.error({ err, payoutRequestId: id }, "to'lov so'rovi bildirishnomasi yuborilmadi");
    }
  }
}

function holderWhere(r: {
  holderType: 'artist' | 'label';
  artistId: string | null;
  labelId: string | null;
}) {
  return r.holderType === 'artist'
    ? { holderType: 'artist' as const, artistId: r.artistId }
    : { holderType: 'label' as const, labelId: r.labelId };
}

function assertAccountUsable(a: { status: string; deletedAt: Date | null }) {
  if (a.status !== 'verified' || a.deletedAt) {
    throw Errors.conflict(
      PAYOUT_REQUEST_ERROR_CODES.accountNotVerified,
      "To'lov rekvizitlari tasdiqlanmagan yoki almashtirilgan — so'rovni rad eting",
    );
  }
}

/** 50000000 tiyin → "500 000". */
export function formatSom(minor: bigint): string {
  const som = minor / 100n;
  return som.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
