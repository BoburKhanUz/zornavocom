import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type ApprovalRequest, type ApprovalStatus } from '@prisma/client';
import type { AdminPermission } from '@zornavo/shared';
import { z, type ZodTypeAny } from 'zod';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import { IntegrationVaultService } from '../integrations/integration-vault.service';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionService } from '../rbac/permission.service';
import { isSettingKey } from '../settings/settings.registry';
import { SettingsService } from '../settings/settings.service';
import { APPROVAL_TTL_MS, approvalView, type ApprovalView } from './approval-view';


/**
 * To'rt ko'z amali uchun ijrochi. Har bir modul o'z amalini `ApprovalService.register()` bilan qo'shadi
 * (masalan, `roles.grant` — admin/users, `takedown.restore` — admin/trust).
 */
export interface ApprovalHandler {
  /** So'rov yaratish uchun kerakli ruxsat (POST /admin/approval-requests orqali). */
  requestPermission: AdminPermission;
  /** Tasdiqlovchida bo'lishi shart ruxsat (so'rovchidan boshqa admin). */
  approvePermission: AdminPermission;
  /** Payload sxemasi — yaratishda tekshiriladi va saqlanadi. */
  payload: ZodTypeAny;
  /**
   * true — so'rov faqat dasturiy `create()` orqali (maxsus endpoint biznes holatini tekshiradi, masalan
   * POST /admin/royalties/runs/:id/request-approval); umumiy POST /admin/approval-requests 400 APPROVAL_ACTION_UNSUPPORTED.
   */
  internalOnly?: boolean;
  /** So'rovni yaratishdan oldingi qo'shimcha tekshiruv (masalan, o'ziga nisbatan amal taqiqi). */
  precheck?: (payload: unknown, requester: AuthUser) => Promise<{ entityType?: string; entityId?: string } | void>;
  summary: (row: Pick<ApprovalRequest, 'entityId' | 'payload'>) => string;
  /**
   * Tasdiqdan keyin bajariladi. `approverId` — tasdiqlagan admin. `response` faqat tasdiqlovchiga bir marta qaytadi
   * (masalan, yangi enrolment tokeni) — DB'ga ham, auditga ham yozilmaydi; `auditMeta` auditga yoziladi.
   */
  execute: (row: ApprovalRequest, approverId: string) => Promise<{ response?: unknown; auditMeta?: unknown } | void>;
}

/** Dasturiy so'rov yaratish (`ApprovalService.create`) parametrlari — maxsus endpoint'lar o'z tekshiruvini qiladi. */
export interface ApprovalCreateInput {
  entityType?: string | null;
  entityId?: string | null;
  payload?: unknown;
  reason?: string | null;
  /** true (standart) — shu (action, entityId) bo'yicha ochiq so'rov bo'lsa 409 APPROVAL_DUPLICATE (so'rovchidan qat'i nazar). */
  uniquePending?: boolean;
}

/** Eski nom (moslik uchun): hozirgi ijro etiladigan amallar ro'yxati runtime'da `executableActions()`. */
export const EXECUTABLE_APPROVAL_ACTIONS = ['settings.update'] as const;

export type { ApprovalView };

/**
 * "To'rt ko'z" tamoyili: xavfli o'zgarish so'rov sifatida yoziladi va FAQAT boshqa admin tasdiqlagach bajariladi.
 * So'rovchi o'zini tasdiqlay olmaydi (ilovada tekshiriladi + DB CHECK `approved_by_id <> requested_by_id`).
 * Tasdiqlovchida amal uchun belgilangan ruxsat bo'lishi shart (handler.approvePermission).
 */
@Injectable()
export class ApprovalService {
  private readonly logger = new Logger(ApprovalService.name);
  private readonly handlers = new Map<string, ApprovalHandler>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionService,
    private readonly audit: AuditService,
    private readonly integrations: IntegrationVaultService,
  ) {
    // settings.update — maxsus yaratish yo'li (PUT /admin/settings/:key), shuning uchun requestPermission ham settings.manage.
    this.register('settings.update', {
      requestPermission: 'settings.manage',
      approvePermission: 'settings.manage',
      payload: { parse: (v: unknown) => v } as unknown as ZodTypeAny,
      summary: (r) => `Sozlama: ${r.entityId}`,
      execute: async (row, approverId) => {
        const key = row.entityId ?? '';
        if (!isSettingKey(key)) throw new Error(`Noma'lum sozlama: ${key}`);
        await this.settings.set(key, (row.payload as { value: unknown }).value, approverId);
      },
    });
    // integrations.update — so'rov faqat PUT /admin/integrations/:id orqali yaratiladi (qiymatlar shifrlangan holda).
    this.register('integrations.update', {
      requestPermission: 'integrations.manage',
      approvePermission: 'integrations.manage',
      payload: z.unknown(),
      precheck: async () => {
        throw Errors.badRequest('APPROVAL_ACTION_UNSUPPORTED', 'Integratsiya kalitlari faqat integratsiyalar sahifasi orqali o\'zgartiriladi');
      },
      summary: (r) => `Integratsiya: ${r.entityId}`,
      execute: async (row) => {
        await this.integrations.applyApproved(row);
      },
    });
  }

  register(action: string, handler: ApprovalHandler): void {
    if (this.handlers.has(action)) throw new Error(`Approval handler allaqachon bor: ${action}`);
    this.handlers.set(action, handler);
  }

  executableActions(): string[] {
    return [...this.handlers.keys()];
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

  /**
   * Dasturiy so'rov yaratish (royalti, to'lov eksporti, IP ro'yxati, ...): chaqiruvchi ruxsat va biznes qoidalarini
   * o'zi tekshiradi. Payload handler sxemasidan o'tkaziladi. Takror ochiq so'rov — 409 APPROVAL_DUPLICATE.
   */
  async create(action: string, requestedById: string, input: ApprovalCreateInput = {}): Promise<ApprovalView> {
    const h = this.handlers.get(action);
    if (!h) throw Errors.badRequest('APPROVAL_ACTION_UNSUPPORTED', 'Bu turdagi so\'rov qo\'llab-quvvatlanmaydi');
    const parsed = h.payload.safeParse(input.payload ?? {});
    if (!parsed.success) throw Errors.badRequest('VALIDATION_ERROR', 'So\'rov ma\'lumotlari noto\'g\'ri', parsed.error.flatten());
    if (input.uniquePending !== false && input.entityId) {
      const open = await this.prisma.approvalRequest.findFirst({
        where: { actionType: action, entityId: input.entityId, status: 'pending', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { id: true },
      });
      if (open) throw Errors.conflict('APPROVAL_DUPLICATE', 'Shu amal uchun ochiq so\'rov allaqachon bor');
    }
    const row = await this.prisma.approvalRequest.create({
      data: {
        actionType: action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        payload: (parsed.data ?? {}) as Prisma.InputJsonValue,
        requestedById,
        requestReason: input.reason ?? null,
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      },
    });
    await this.audit.log({ actorUserId: requestedById, action: 'approval.request', entityType: 'approval_request', entityId: row.id, meta: { action, entityId: input.entityId ?? null } });
    return this.view(row);
  }

  /** Umumiy so'rov yaratish: amal ro'yxatdan o'tgan, so'rovchida ruxsat bor, payload sxemaga mos. */
  async request(user: AuthUser, action: string, payload: unknown, reason?: string): Promise<ApprovalView> {
    const h = this.handlers.get(action);
    if (!h || h.internalOnly || action === 'settings.update') throw Errors.badRequest('APPROVAL_ACTION_UNSUPPORTED', 'Bu turdagi so\'rov qo\'llab-quvvatlanmaydi');
    if (!(await this.permissions.has(user, h.requestPermission))) throw Errors.forbidden();
    const parsed = h.payload.safeParse(payload);
    if (!parsed.success) throw Errors.badRequest('VALIDATION_ERROR', 'So\'rov ma\'lumotlari noto\'g\'ri', parsed.error.flatten());
    const entity = (await h.precheck?.(parsed.data, user)) ?? {};
    // Bir xil ochiq so'rovni takrorlamaslik
    const dup = await this.prisma.approvalRequest.findFirst({
      where: { actionType: action, status: 'pending', entityId: entity.entityId ?? null, requestedById: user.id, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (dup) throw Errors.conflict('APPROVAL_DUPLICATE', 'Shu amal uchun ochiq so\'rov allaqachon bor');
    const row = await this.prisma.approvalRequest.create({
      data: {
        actionType: action,
        entityType: entity.entityType ?? null,
        entityId: entity.entityId ?? null,
        payload: parsed.data as Prisma.InputJsonValue,
        requestedById: user.id,
        requestReason: reason ?? null,
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      },
    });
    await this.audit.log({ actorUserId: user.id, action: 'approval.request', entityType: 'approval_request', entityId: row.id, meta: { action, entityId: entity.entityId } });
    return this.view(row);
  }

  /** Ro'yxat: faqat foydalanuvchi tasdiqlay oladigan yoki o'zi yaratgan so'rovlar. */
  async list(status?: ApprovalStatus, limit = 50, viewer?: AuthUser, action?: string): Promise<ApprovalView[]> {
    await this.prisma.approvalRequest.updateMany({
      where: { status: 'pending', expiresAt: { lt: new Date() } },
      data: { status: 'expired' },
    });
    let actions: string[] | undefined;
    if (viewer) {
      const set = await this.permissions.forUser(viewer);
      actions = set.all ? undefined : [...this.handlers.entries()].filter(([, h]) => set.codes.has(h.approvePermission)).map(([a]) => a);
    }
    const rows = await this.prisma.approvalRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(action ? { actionType: action } : {}),
        ...(actions ? { OR: [{ actionType: { in: actions } }, { requestedById: viewer!.id }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => this.view(r));
  }

  async get(id: string): Promise<ApprovalView> {
    const row = await this.prisma.approvalRequest.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('So\'rov topilmadi');
    return this.view(row);
  }

  async approve(id: string, approver: AuthUser | string, note?: string): Promise<ApprovalView> {
    const row = await this.decide(id, approver, 'approved', note);
    const approverId = typeof approver === 'string' ? approver : approver.id;
    try {
      const h = this.handlers.get(row.actionType)!;
      const out = (await h.execute(row, approverId)) ?? {};
      const done = await this.prisma.approvalRequest.update({ where: { id }, data: { status: 'executed', executedAt: new Date() } });
      await this.audit.log({ actorUserId: approverId, action: 'approval.execute', entityType: row.entityType, entityId: row.entityId, meta: { approvalId: id, approvalRequestId: id, action: row.actionType, requestedBy: row.requestedById, ...(out.auditMeta ? { detail: out.auditMeta } : {}) } });
      return out.response === undefined ? this.view(done) : { ...this.view(done), result: out.response };
    } catch (err) {
      this.logger.error({ err, id, action: row.actionType }, 'Tasdiqlangan amal bajarilmadi');
      const failed = await this.prisma.approvalRequest.update({
        where: { id },
        data: { status: 'failed', executionError: String((err as Error).message ?? err).slice(0, 2000) },
      });
      return this.view(failed);
    }
  }

  async reject(id: string, approver: AuthUser | string, note?: string): Promise<ApprovalView> {
    return this.view(await this.decide(id, approver, 'rejected', note));
  }

  /** Atomar qaror: faqat pending, muddati o'tmagan, so'rovchidan boshqa va ruxsati bor admin. */
  private async decide(id: string, approver: AuthUser | string, status: 'approved' | 'rejected', note?: string): Promise<ApprovalRequest> {
    const approverId = typeof approver === 'string' ? approver : approver.id;
    const row = await this.prisma.approvalRequest.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('So\'rov topilmadi');
    const h = this.handlers.get(row.actionType);
    if (!h) throw Errors.badRequest('APPROVAL_ACTION_UNSUPPORTED', 'Bu turdagi so\'rov hozircha qo\'llab-quvvatlanmaydi');
    if (row.requestedById === approverId) throw Errors.forbidden('O\'z so\'rovingizni tasdiqlay olmaysiz', 'FOUR_EYES_SELF');
    if (typeof approver !== 'string') {
      if (!(await this.permissions.has(approver, h.approvePermission))) throw Errors.forbidden();
    } else {
      const perms = await this.permissions.load(approverId);
      if (!perms.all && !perms.codes.has(h.approvePermission)) throw Errors.forbidden();
    }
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

  private view(r: ApprovalRequest): ApprovalView {
    const h = this.handlers.get(r.actionType);
    let summary = r.actionType;
    try {
      summary = h ? h.summary(r) : r.actionType;
    } catch {
      /* summary ixtiyoriy */
    }
    return { ...approvalView(r), summary };
  }
}
