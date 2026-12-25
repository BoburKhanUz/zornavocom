import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  type ApprovalRequest,
  type IntegrationSecret,
  type IntegrationState,
} from '@prisma/client';
import {
  integrationDef,
  integrationFieldSchema,
  INTEGRATION_IDS,
  isIntegrationId,
  type IntegrationFieldStatus,
  type IntegrationHistoryEntry,
  type IntegrationId,
  type IntegrationStatus,
  type IntegrationTestResult,
} from '@zornavo/shared';
import { isIP } from 'node:net';
import { APPROVAL_TTL_MS, approvalView, type ApprovalView } from '../admin/approval-view';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { isComplete, resolveField, vaultAad } from './integration-config.core';
import { INTEGRATIONS_ENV, IntegrationConfigService } from './integration-config.service';
import { IntegrationTesterService } from './integration-tester.service';

export const INTEGRATION_APPROVAL_ACTION = 'integrations.update';
/** IP ruxsat ro'yxati (ip_allowlist) doirasi: yozuv bo'lsa — integratsiya endpointlari faqat shu manzillardan. */
export const INTEGRATIONS_IP_SCOPE = 'integrations';
/** `last4` faqat shu uzunlikdan oshgan sirlar uchun (qisqa sirning katta qismi ochilmasin). */
const LAST4_MIN_LENGTH = 12;

export interface ActorContext {
  userId: string;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface UpdateInput {
  values: Record<string, string>;
  clear: string[];
  reason?: string;
}

export type UpdateResult =
  | { applied: true; integration: IntegrationStatus }
  | { approvalRequired: true; approvalRequest: ApprovalView };

interface ApprovalPayload {
  integration: IntegrationId;
  changedFields: string[];
  clearedFields: string[];
  /** Yangi qiymatlar — shifrlangan (AAD: integratsiya + so'rovchi). Klientga va auditga hech qachon chiqmaydi. */
  valuesEnc: string;
}

const approvalAad = (integration: string, requestedById: string) =>
  `integration-approval:${integration}:${requestedById}`;

/**
 * Integratsiyalar seyfi: holat (sirlarsiz), yozish (to'g'ridan-to'g'ri yoki to'rt ko'z), tekshirish, tarix.
 * Qiymatlar faqat FieldEncryptionService orqali shifrlangan holda saqlanadi; javoblar, audit va loglarda — faqat maydon nomlari.
 */
@Injectable()
export class IntegrationVaultService {
  private readonly logger = new Logger(IntegrationVaultService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly audit: AuditService,
    private readonly config: IntegrationConfigService,
    private readonly tester: IntegrationTesterService,
    @Inject(INTEGRATIONS_ENV) private readonly env: Readonly<Record<string, string | undefined>>,
  ) {}

  parseId(raw: string): IntegrationId {
    if (!isIntegrationId(raw))
      throw Errors.notFound('Integratsiya topilmadi', 'INTEGRATION_NOT_FOUND');
    return raw;
  }

  // ---------------------------------------------------------------- o'qish

  async list(): Promise<IntegrationStatus[]> {
    const [rows, states, pending] = await Promise.all([
      this.prisma.integrationSecret.findMany(),
      this.prisma.integrationState.findMany(),
      this.pendingApprovals(),
    ]);
    return INTEGRATION_IDS.map((id) =>
      this.buildStatus(
        id,
        rows.filter((r) => r.integration === id),
        states.find((s) => s.integration === id) ?? null,
        pending.get(id) ?? null,
      ),
    );
  }

  async status(id: IntegrationId): Promise<IntegrationStatus> {
    const [rows, state, pending] = await Promise.all([
      this.prisma.integrationSecret.findMany({ where: { integration: id } }),
      this.prisma.integrationState.findUnique({ where: { integration: id } }),
      this.pendingApprovals(id),
    ]);
    return this.buildStatus(id, rows, state, pending.get(id) ?? null);
  }

  async history(id: IntegrationId, limit: number): Promise<IntegrationHistoryEntry[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { entityType: 'integration', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        action: true,
        actorUserId: true,
        createdAt: true,
        after: true,
        meta: true,
      },
    });
    return rows.map((r) => {
      const after = (r.after ?? {}) as {
        changedFields?: unknown;
        clearedFields?: unknown;
        code?: unknown;
      };
      const meta = (r.meta ?? {}) as { approvalRequestId?: unknown };
      return {
        id: r.id,
        action: r.action,
        actorUserId: r.actorUserId,
        at: r.createdAt.toISOString(),
        changedFields: stringArray(after.changedFields),
        clearedFields: stringArray(after.clearedFields),
        approvalRequestId:
          typeof meta.approvalRequestId === 'string' ? meta.approvalRequestId : null,
        testCode: typeof after.code === 'string' ? after.code : null,
      };
    });
  }

  // ---------------------------------------------------------------- yozish

  async update(id: IntegrationId, input: UpdateInput, actor: ActorContext): Promise<UpdateResult> {
    const def = integrationDef(id);
    if (def.readOnly)
      throw Errors.forbidden(
        'Bu integratsiya faqat server (env) orqali sozlanadi',
        'INTEGRATION_READ_ONLY',
      );
    const { values, clear } = this.validate(id, input);
    await this.assertEndpointChangeSafe(id, values, clear);
    const changedFields = Object.keys(values).sort();
    const clearedFields = [...clear].sort();

    if (def.fourEyes) {
      const existing = await this.pendingApprovals(id);
      if (existing.has(id))
        throw Errors.conflict(
          'INTEGRATION_APPROVAL_PENDING',
          "Bu integratsiya uchun tasdiq kutilayotgan so'rov bor",
        );
      const payload: ApprovalPayload = {
        integration: id,
        changedFields,
        clearedFields,
        valuesEnc: this.crypto.encryptJson(values, approvalAad(id, actor.userId)),
      };
      const row = await this.prisma.approvalRequest.create({
        data: {
          actionType: INTEGRATION_APPROVAL_ACTION,
          entityType: 'integration',
          entityId: id,
          payload: payload as unknown as Prisma.InputJsonValue,
          requestedById: actor.userId,
          requestReason: input.reason ?? null,
          expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
        },
      });
      await this.auditLog(
        'integrations.update.requested',
        id,
        actor,
        { changedFields, clearedFields },
        { approvalRequestId: row.id },
      );
      return { approvalRequired: true, approvalRequest: approvalView(row) };
    }

    await this.write(id, values, clear, actor.userId);
    await this.auditLog(
      'integrations.update',
      id,
      actor,
      { changedFields, clearedFields },
      input.reason ? { reason: input.reason } : undefined,
    );
    return { applied: true, integration: await this.status(id) };
  }

  /** ApprovalService chaqiradi: boshqa super admin tasdiqlagach shifrlangan qiymatlar qo'llanadi. */
  async applyApproved(row: ApprovalRequest): Promise<void> {
    const payload = row.payload as unknown as Partial<ApprovalPayload>;
    const id = row.entityId ?? '';
    if (
      !isIntegrationId(id) ||
      payload.integration !== id ||
      typeof payload.valuesEnc !== 'string'
    ) {
      throw new Error("Integratsiya so'rovi formati noto'g'ri");
    }
    let values: Record<string, string>;
    try {
      values = this.crypto.decryptJson<Record<string, string>>(
        payload.valuesEnc,
        approvalAad(id, row.requestedById),
      );
    } catch {
      throw new Error("Integratsiya so'rovi qiymatlari ochilmadi");
    }
    // Registry o'zgargan bo'lishi mumkin — qayta tekshiramiz (xato matnida qiymat yo'q).
    const validated = this.validate(id, { values, clear: stringArray(payload.clearedFields) });
    await this.assertEndpointChangeSafe(id, validated.values, validated.clear);
    const approverId = row.approvedById ?? row.requestedById;
    await this.write(id, validated.values, validated.clear, approverId);
    await this.auditLog(
      'integrations.update',
      id,
      { userId: approverId, ip: null, userAgent: null, requestId: null },
      {
        changedFields: Object.keys(validated.values).sort(),
        clearedFields: [...validated.clear].sort(),
      },
      { approvalRequestId: row.id, requestedBy: row.requestedById },
    );
  }

  async runTest(id: IntegrationId, actor: ActorContext): Promise<IntegrationTestResult> {
    const def = integrationDef(id);
    if (def.readOnly)
      throw Errors.forbidden(
        'Bu integratsiya faqat server (env) orqali sozlanadi',
        'INTEGRATION_READ_ONLY',
      );
    const cfg = await this.config.get(id);
    const r = await this.tester.test(id, cfg);
    const at = new Date();
    if (r.code !== 'NOT_SUPPORTED') {
      const data = {
        lastTestAt: at,
        lastTestOk: r.ok,
        lastTestCode: r.code,
        lastTestDetail: r.detail,
        lastTestLatencyMs: r.latencyMs,
        lastTestById: actor.userId,
      };
      await this.prisma.integrationState.upsert({
        where: { integration: id },
        create: { integration: id, ...data },
        update: data,
      });
    }
    await this.auditLog('integrations.test', id, actor, { code: r.code, ok: r.ok });
    return {
      ok: r.ok,
      code: r.code,
      detail: r.detail,
      latencyMs: r.latencyMs,
      at: at.toISOString(),
    };
  }

  /**
   * `ip_allowlist` (scope = integrations) bo'sh bo'lmasa — mijoz IP ro'yxatda bo'lishi shart.
   * CIDR tekshiruvi PostgreSQL `inet <<=` operatori bilan (Prisma `Inet` turi prefiksli qiymatni o'qiy olmaydi).
   */
  async assertIpAllowed(ip: string | null): Promise<void> {
    const [{ total }] = await this.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM ip_allowlist
      WHERE scope = ${INTEGRATIONS_IP_SCOPE} AND (expires_at IS NULL OR expires_at > now())`;
    if (total === 0) return;
    if (ip && isIP(ip)) {
      const [{ allowed }] = await this.prisma.$queryRaw<{ allowed: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM ip_allowlist
          WHERE scope = ${INTEGRATIONS_IP_SCOPE} AND (expires_at IS NULL OR expires_at > now()) AND ${ip}::inet <<= cidr
        ) AS allowed`;
      if (allowed) return;
    }
    throw Errors.forbidden(
      'Bu IP manzildan integratsiyalarni boshqarish taqiqlangan',
      'IP_NOT_ALLOWED',
    );
  }

  // ---------------------------------------------------------------- ichki

  /** Maydon nomlari va formatini tekshiradi. Xato tafsilotlarida faqat maydon nomi va kod — qiymat yo'q. */
  private validate(id: IntegrationId, input: { values: Record<string, string>; clear: string[] }) {
    const def = integrationDef(id);
    const known = new Map(def.fields.map((f) => [f.key, f]));
    const issues: { field: string; code: string }[] = [];
    const values: Record<string, string> = {};
    for (const [key, raw] of Object.entries(input.values)) {
      const f = known.get(key);
      if (!f) {
        issues.push({ field: key.slice(0, 64), code: 'unknown_field' });
        continue;
      }
      const parsed = integrationFieldSchema(f).safeParse(raw);
      if (!parsed.success)
        issues.push({ field: key, code: parsed.error.issues[0]?.code ?? 'invalid' });
      else values[key] = parsed.data;
    }
    const clear = [...new Set(input.clear)];
    for (const key of clear) {
      if (!known.has(key)) issues.push({ field: key.slice(0, 64), code: 'unknown_field' });
      else if (key in values) issues.push({ field: key, code: 'set_and_clear' });
    }
    if (issues.length)
      throw Errors.badRequest(
        'INVALID_INTEGRATION_VALUE',
        "Integratsiya qiymatlari noto'g'ri",
        issues,
      );
    return { values, clear };
  }

  /**
   * Manzil (url/host) o'zgarsa — saqlangan sirlar yangi manzilga yuborilib "o'g'irlanmasin" (seyf faqat yozish uchun):
   * 1) URL faqat `https://`, IP literal, localhost va ichki nomlar (`.local`, `.internal`, bitta yorliqli) taqiqlangan (SSRF);
   * 2) shu integratsiyaning sozlangan (DB yoki env) barcha sirlari o'sha so'rovda qayta kiritilishi yoki tozalanishi shart.
   */
  private async assertEndpointChangeSafe(
    id: IntegrationId,
    values: Record<string, string>,
    clear: string[],
  ): Promise<void> {
    const def = integrationDef(id);
    const endpointFields = def.fields.filter(
      (f) => f.kind === 'public' && (f.format === 'url' || f.format === 'host') && f.key in values,
    );
    if (!endpointFields.length) return;
    const issues: { field: string; code: string }[] = [];
    for (const f of endpointFields) {
      const host = f.format === 'url' ? safeUrlHost(values[f.key]) : values[f.key].toLowerCase();
      if (!host || isForbiddenHost(host))
        issues.push({
          field: f.key,
          code: f.format === 'url' ? 'https_public_host_required' : 'public_host_required',
        });
    }
    const rows = await this.prisma.integrationSecret.findMany({
      where: { integration: id },
      select: { field: true },
    });
    const stored = new Set(rows.map((r) => r.field));
    for (const f of def.fields) {
      if (f.kind !== 'secret' || f.key in values || clear.includes(f.key)) continue;
      const configured = stored.has(f.key) || resolveField(f, undefined, this.env).source === 'env';
      if (configured) issues.push({ field: f.key, code: 'secret_required_on_endpoint_change' });
    }
    if (issues.length)
      throw Errors.badRequest(
        'INVALID_INTEGRATION_VALUE',
        "Manzil o'zgarganda sirlarni qayta kiriting",
        issues,
      );
  }

  private async write(
    id: IntegrationId,
    values: Record<string, string>,
    clear: string[],
    actorUserId: string,
  ): Promise<void> {
    const def = integrationDef(id);
    await this.prisma.$transaction(async (tx) => {
      for (const [field, value] of Object.entries(values)) {
        const f = def.fields.find((x) => x.key === field)!;
        const last4 =
          f.kind === 'secret' && f.showLast4 && value.length >= LAST4_MIN_LENGTH
            ? value.slice(-4)
            : null;
        const data = {
          valueEnc: this.crypto.encrypt(value, vaultAad(id, field)),
          last4,
          updatedById: actorUserId,
        };
        await tx.integrationSecret.upsert({
          where: { integration_field: { integration: id, field } },
          create: { integration: id, field, ...data },
          update: data,
        });
      }
      if (clear.length)
        await tx.integrationSecret.deleteMany({ where: { integration: id, field: { in: clear } } });
      // Kalit o'zgardi — eski tekshiruv natijasi endi haqiqiy emas.
      await tx.integrationState.deleteMany({ where: { integration: id } });
    });
    await this.config.invalidate(id);
  }

  private async auditLog(
    action: string,
    id: IntegrationId,
    actor: ActorContext,
    after: Record<string, unknown>,
    meta?: Record<string, unknown>,
  ) {
    await this.audit.log({
      actorUserId: actor.userId,
      action,
      entityType: 'integration',
      entityId: id,
      after,
      meta,
      ip: actor.ip,
      userAgent: actor.userAgent,
      requestId: actor.requestId,
    });
  }

  private async pendingApprovals(id?: IntegrationId) {
    const rows = await this.prisma.approvalRequest.findMany({
      where: {
        actionType: INTEGRATION_APPROVAL_ACTION,
        status: 'pending',
        expiresAt: { gt: new Date() },
        ...(id ? { entityId: id } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, entityId: true, createdAt: true, requestedById: true },
    });
    const map = new Map<string, { id: string; requestedAt: string; requestedBy: string }>();
    for (const r of rows) {
      if (r.entityId && !map.has(r.entityId))
        map.set(r.entityId, {
          id: r.id,
          requestedAt: r.createdAt.toISOString(),
          requestedBy: r.requestedById,
        });
    }
    return map;
  }

  private buildStatus(
    id: IntegrationId,
    rows: IntegrationSecret[],
    state: IntegrationState | null,
    pendingApproval: { id: string; requestedAt: string; requestedBy: string } | null,
  ): IntegrationStatus {
    const def = integrationDef(id);
    const effective: Record<string, string | undefined> = {};
    const fields: IntegrationFieldStatus[] = def.fields.map((f) => {
      const row = def.readOnly ? undefined : rows.find((r) => r.field === f.key);
      let dbValue: string | undefined;
      if (row) {
        // Ochiq maydon qiymatini ko'rsatish uchun deshifrlaymiz; sirlar deshifrlanmaydi (bor/yo'q yetarli).
        if (f.kind === 'public') {
          try {
            dbValue = this.crypto.decrypt(row.valueEnc, vaultAad(id, f.key));
          } catch {
            this.logger.error(
              { integration: id, field: f.key },
              'Integratsiya qiymati deshifrlanmadi',
            );
          }
        } else dbValue = '\u0000';
      }
      const r = resolveField(f, dbValue, this.env);
      effective[f.key] = r.value;
      return {
        key: f.key,
        kind: f.kind,
        format: f.format,
        required: f.required,
        ...(f.options ? { options: [...f.options] } : {}),
        configured: r.source === 'db' || r.source === 'env',
        source: r.source,
        value: f.kind === 'public' && !def.readOnly ? (r.value ?? null) : null,
        last4: row?.last4 ?? null,
        updatedAt: row?.updatedAt.toISOString() ?? null,
        updatedBy: row?.updatedById ?? null,
      };
    });
    const sources = new Set(fields.filter((f) => f.configured).map((f) => f.source));
    const latest = rows.reduce<IntegrationSecret | null>(
      (acc, r) => (!acc || r.updatedAt > acc.updatedAt ? r : acc),
      null,
    );
    return {
      id,
      category: def.category,
      readOnly: def.readOnly ?? false,
      fourEyes: def.fourEyes ?? false,
      test: def.test,
      configured: isComplete(def, effective),
      source:
        sources.size === 0 ? 'none' : sources.size > 1 ? 'mixed' : sources.has('db') ? 'db' : 'env',
      fields,
      lastTest:
        state?.lastTestAt && state.lastTestCode
          ? {
              ok: state.lastTestOk ?? false,
              code: state.lastTestCode as IntegrationTestResult['code'],
              detail: state.lastTestDetail,
              latencyMs: state.lastTestLatencyMs,
              at: state.lastTestAt.toISOString(),
            }
          : null,
      updatedAt: latest?.updatedAt.toISOString() ?? null,
      updatedBy: latest?.updatedById ?? null,
      pendingApproval,
    };
  }
}

/** `https://` URL'ning host qismi (kichik harf); boshqa sxema yoki yaroqsiz URL — null. */
function safeUrlHost(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

/** IP literal, localhost, ichki zonalar va bitta yorliqli nomlar (Docker servis nomlari: `redis`, `postgres`). */
function isForbiddenHost(host: string): boolean {
  const h = host.replace(/\.$/, '');
  if (!h || isIP(h)) return true;
  if (!h.includes('.')) return true;
  return /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(h);
}

function stringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
