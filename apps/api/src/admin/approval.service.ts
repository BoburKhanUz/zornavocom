import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type ApprovalRequest, type ApprovalStatus } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { isSettingKey } from '../settings/settings.registry';
import { SettingsService } from '../settings/settings.service';

/** Tasdiq so'rovi amal qilish muddati. */
const APPROVAL_TTL_MS = 72 * 3600 * 1000;

/** Hozircha ijro etiladigan to'rt ko'z amallari (FOUR_EYES_ACTIONS'dan). Qolganlari endpointlari bilan qo'shiladi. */
export const EXECUTABLE_APPROVAL_ACTIONS = ['settings.update'] as const;
export type ExecutableApprovalAction = (typeof EXECUTABLE_APPROVAL_ACTIONS)[number];

export interface ApprovalView {
  id: string;
  action: string;
  summary: string;
  entityType: string | null;
  entityId: string | null;
  payload: unknown;
  requestedBy: string;
  requestedAt: string;
  requestReason: string | null;
  status: ApprovalStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  executedAt: string | null;
  executionError: string | null;
  expiresAt: string | null;
}

/**
 * "To'rt ko'z" tamoyili: xavfli o'zgarish so'rov sifatida yoziladi va FAQAT boshqa admin tasdiqlagach bajariladi.
 * So'rovchi o'zini tasdiqlay olmaydi (ilovada tekshiriladi + DB CHECK `approved_by_id <> requested_by_id`).
 */
@Injectable()
export class ApprovalService {
  private readonly logger = new Logger(ApprovalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async requestSettingChange(key: string, value: unknown, requestedById: string, reason?: string): Promise<ApprovalView> {
    if (!isSettingKey(key)) throw Errors.notFound('Sozlama topilmadi');
    const parsed = this.settings.validate(key, value);
    const row = await this.prisma.approvalRequest.create({
      data: {
        actionType: 'settings.update',
        entityType: 'setting',
        entityId: key,
        payload: { value: parsed } as Prisma.InputJsonValue,
        requestedById,
        requestReason: reason ?? null,
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      },
    });
    return this.view(row);
  }

  async list(status?: ApprovalStatus, limit = 50): Promise<ApprovalView[]> {
    // Muddati o'tganlarni belgilab qo'yamiz (ro'yxat to'g'ri ko'rinsin).
    await this.prisma.approvalRequest.updateMany({
      where: { status: 'pending', expiresAt: { lt: new Date() } },
      data: { status: 'expired' },
    });
    const rows = await this.prisma.approvalRequest.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => this.view(r));
  }

  async approve(id: string, approverId: string, note?: string): Promise<ApprovalView> {
    const row = await this.decide(id, approverId, 'approved', note);
    try {
      await this.execute(row);
      const done = await this.prisma.approvalRequest.update({ where: { id }, data: { status: 'executed', executedAt: new Date() } });
      return this.view(done);
    } catch (err) {
      this.logger.error({ err, id, action: row.actionType }, 'Tasdiqlangan amal bajarilmadi');
      const failed = await this.prisma.approvalRequest.update({
        where: { id },
        data: { status: 'failed', executionError: String((err as Error).message ?? err).slice(0, 2000) },
      });
      return this.view(failed);
    }
  }

  async reject(id: string, approverId: string, note?: string): Promise<ApprovalView> {
    return this.view(await this.decide(id, approverId, 'rejected', note));
  }

  /** Atomar qaror: faqat pending, muddati o'tmagan va so'rovchidan boshqa admin. */
  private async decide(id: string, approverId: string, status: 'approved' | 'rejected', note?: string): Promise<ApprovalRequest> {
    const row = await this.prisma.approvalRequest.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('So\'rov topilmadi');
    if (!(EXECUTABLE_APPROVAL_ACTIONS as readonly string[]).includes(row.actionType)) {
      throw Errors.badRequest('APPROVAL_ACTION_UNSUPPORTED', 'Bu turdagi so\'rov hozircha qo\'llab-quvvatlanmaydi');
    }
    if (row.requestedById === approverId) throw Errors.forbidden('O\'z so\'rovingizni tasdiqlay olmaysiz', 'FOUR_EYES_SELF');
    if (row.status !== 'pending') throw Errors.conflict('APPROVAL_NOT_PENDING', 'So\'rov allaqachon ko\'rib chiqilgan');
    if (row.expiresAt && row.expiresAt <= new Date()) {
      await this.prisma.approvalRequest.updateMany({ where: { id, status: 'pending' }, data: { status: 'expired' } });
      throw Errors.conflict('APPROVAL_EXPIRED', 'So\'rov muddati o\'tgan');
    }
    const res = await this.prisma.approvalRequest.updateMany({
      where: { id, status: 'pending', requestedById: { not: approverId } },
      data: { status, approvedById: approverId, decidedAt: new Date(), decisionNote: note ?? null },
    });
    if (res.count !== 1) throw Errors.conflict('APPROVAL_NOT_PENDING', 'So\'rov allaqachon ko\'rib chiqilgan');
    return this.prisma.approvalRequest.findUniqueOrThrow({ where: { id } });
  }

  private async execute(row: ApprovalRequest): Promise<void> {
    if (row.actionType === 'settings.update') {
      const key = row.entityId ?? '';
      if (!isSettingKey(key)) throw new Error(`Noma'lum sozlama: ${key}`);
      await this.settings.set(key, (row.payload as { value: unknown }).value, row.approvedById ?? undefined);
      return;
    }
    throw new Error(`Ijro etilmaydigan amal: ${row.actionType}`);
  }

  private view(r: ApprovalRequest): ApprovalView {
    return {
      id: r.id,
      action: r.actionType,
      summary: r.actionType === 'settings.update' ? `Sozlama: ${r.entityId}` : r.actionType,
      entityType: r.entityType,
      entityId: r.entityId,
      payload: r.payload,
      requestedBy: r.requestedById,
      requestedAt: r.createdAt.toISOString(),
      requestReason: r.requestReason,
      status: r.status,
      decidedBy: r.approvedById,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionNote: r.decisionNote,
      executedAt: r.executedAt?.toISOString() ?? null,
      executionError: r.executionError,
      expiresAt: r.expiresAt?.toISOString() ?? null,
    };
  }
}
