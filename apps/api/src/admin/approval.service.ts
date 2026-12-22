import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type ApprovalRequest, type ApprovalStatus } from '@prisma/client';
import type { AdminPermission } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionService } from '../rbac/permission.service';
import { isSettingKey } from '../settings/settings.registry';
import { SettingsService } from '../settings/settings.service';

/** Tasdiq so'rovi amal qilish muddati. */
const APPROVAL_TTL_MS = 72 * 3600 * 1000;

/**
 * To'rt ko'z amali ijrochisi. Modul o'z amalini `onModuleInit` da ro'yxatdan o'tkazadi
 * (`approvals.registerExecutor(...)`). `permission` — so'rovni ko'rish va tasdiqlash uchun kerak bo'lgan ruxsat.
 * `execute` tasdiqdan keyin bir marta chaqiriladi; xato bo'lsa so'rov `failed` bo'ladi (qayta bajarilmaydi).
 */
export interface ApprovalExecutor {
  action: string;
  permission: AdminPermission;
  summary?: (row: ApprovalRequest) => string;
  execute: (row: ApprovalRequest, approverId: string) => Promise<unknown>;
}

export interface ApprovalRequestInput {
  entityType?: string | null;
  entityId?: string | null;
  payload?: unknown;
  reason?: string | null;
  /** true — shu (action, entityId) bo'yicha ochiq so'rov bo'lsa 409 (standart: true). */
  uniquePending?: boolean;
}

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
  private readonly executors = new Map<string, ApprovalExecutor>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionService,
  ) {
    this.registerExecutor({
      action: 'settings.update',
      permission: 'settings.manage',
      summary: (r) => `Sozlama: ${r.entityId}`,
      execute: async (row) => {
        const key = row.entityId ?? '';
        if (!isSettingKey(key)) throw new Error(`Noma'lum sozlama: ${key}`);
        await this.settings.set(key, (row.payload as { value: unknown }).value, row.approvedById ?? undefined);
      },
    });
  }

  registerExecutor(executor: ApprovalExecutor): void {
    this.executors.set(executor.action, executor);
  }

  executorFor(action: string): ApprovalExecutor | undefined {
    return this.executors.get(action);
  }

  /** Foydalanuvchi bu amal bo'yicha so'rovlarni ko'rishi/tasdiqlashi mumkinmi. */
  async canHandle(user: AuthUser, action: string): Promise<boolean> {
    const ex = this.executors.get(action);
    return this.permissions.has(user, ex?.permission ?? 'settings.manage');
  }

  /** Umumiy so'rov yaratish (ijrochisi ro'yxatdan o'tgan amal uchun). */
  async request(action: string, requestedById: string, input: ApprovalRequestInput = {}): Promise<ApprovalView> {
    if (!this.executors.has(action)) throw Errors.badRequest('APPROVAL_ACTION_UNSUPPORTED', 'Bu turdagi so\'rov qo\'llab-quvvatlanmaydi');
    if (input.uniquePending !== false && input.entityId) {
      const open = await this.prisma.approvalRequest.findFirst({
        where: { actionType: action, entityId: input.entityId, status: 'pending', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { id: true },
      });
      if (open) throw Errors.conflict('APPROVAL_ALREADY_PENDING', 'Bu amal bo\'yicha tasdiq so\'rovi allaqachon kutilmoqda');
    }
    const row = await this.prisma.approvalRequest.create({
      data: {
        actionType: action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        requestedById,
        requestReason: input.reason ?? null,
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      },
    });
    return this.view(row);
  }

  async get(id: string): Promise<ApprovalView | null> {
    const row = await this.prisma.approvalRequest.findUnique({ where: { id } });
    return row ? this.view(row) : null;
  }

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

  /** Foydalanuvchi ko'ra oladigan amallar bo'yicha ro'yxat. */
  async listFor(user: AuthUser, status?: ApprovalStatus, limit = 50, action?: string): Promise<ApprovalView[]> {
    const set = await this.permissions.forUser(user);
    const visible = set.all
      ? undefined
      : [...this.executors.values()].filter((e) => set.codes.has(e.permission)).map((e) => e.action);
    if (visible && !visible.length) return [];
    const actions = action ? (visible && !visible.includes(action) ? [] : [action]) : visible;
    if (actions && !actions.length) return [];
    return this.list(status, limit, actions);
  }

  async list(status?: ApprovalStatus, limit = 50, actions?: string[]): Promise<ApprovalView[]> {
    // Muddati o'tganlarni belgilab qo'yamiz (ro'yxat to'g'ri ko'rinsin).
    await this.prisma.approvalRequest.updateMany({
      where: { status: 'pending', expiresAt: { lt: new Date() } },
      data: { status: 'expired' },
    });
    const rows = await this.prisma.approvalRequest.findMany({
      where: { ...(status ? { status } : {}), ...(actions ? { actionType: { in: actions } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => this.view(r));
  }

  /** Tasdiqlash: `user` berilsa amalga mos ruxsat ham tekshiriladi. */
  async approve(id: string, approverId: string, note?: string, user?: AuthUser): Promise<ApprovalView> {
    await this.assertCanHandle(id, user);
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

  async reject(id: string, approverId: string, note?: string, user?: AuthUser): Promise<ApprovalView> {
    await this.assertCanHandle(id, user);
    return this.view(await this.decide(id, approverId, 'rejected', note));
  }

  private async assertCanHandle(id: string, user?: AuthUser): Promise<void> {
    if (!user) return;
    const row = await this.prisma.approvalRequest.findUnique({ where: { id }, select: { actionType: true } });
    if (!row) throw Errors.notFound('So\'rov topilmadi');
    // Ruxsati yo'q admin uchun so'rov mavjudligi oshkor qilinmaydi.
    if (!(await this.canHandle(user, row.actionType))) throw Errors.notFound('So\'rov topilmadi');
  }

  /** Atomar qaror: faqat pending, muddati o'tmagan va so'rovchidan boshqa admin. */
  private async decide(id: string, approverId: string, status: 'approved' | 'rejected', note?: string): Promise<ApprovalRequest> {
    const row = await this.prisma.approvalRequest.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('So\'rov topilmadi');
    if (!this.executors.has(row.actionType)) {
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
    const ex = this.executors.get(row.actionType);
    if (!ex) throw new Error(`Ijro etilmaydigan amal: ${row.actionType}`);
    await ex.execute(row, row.approvedById ?? '');
  }

  private view(r: ApprovalRequest): ApprovalView {
    return {
      id: r.id,
      action: r.actionType,
      summary: this.executors.get(r.actionType)?.summary?.(r) ?? r.actionType,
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
