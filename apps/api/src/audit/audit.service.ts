import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { redactAuditPayload } from './redact';

export interface AuditEntry {
  actorUserId?: string | null;
  impersonatorUserId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  meta?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/**
 * Audit jurnali. Jadval faqat qo'shiladi (DB triggeri UPDATE/DELETE ni taqiqlaydi), API'da o'zgartirish yo'li yo'q.
 * before/after/meta faqat redactAuditPayload'dan o'tib yoziladi: ID'lar va maskalangan qiymatlar, sirlar yo'q.
 * entity_changes.diff ham `recordChange()` orqali xuddi shu helper bilan yoziladi.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorUserId: entry.actorUserId ?? null,
          impersonatorUserId: entry.impersonatorUserId ?? null,
          action: entry.action,
          entityType: entry.entityType ?? null,
          entityId: entry.entityId ?? null,
          before: toJson(redactAuditPayload(entry.before)),
          after: toJson(redactAuditPayload(entry.after)),
          meta: toJson(redactAuditPayload(entry.meta)),
          ip: entry.ip ?? null,
          userAgent: entry.userAgent ?? null,
          requestId: entry.requestId ?? null,
        },
      });
    } catch (err) {
      // Audit yozilmasa ham asosiy amal buzilmasin, lekin xato albatta logga tushsin.
      this.logger.error({ err, action: entry.action }, 'Audit yozuvi saqlanmadi');
    }
  }

  /** Ob'ekt o'zgarishi tarixi (entity_changes). diff: {"field": {"from", "to"}} — redaksiya qilinadi. */
  async recordChange(input: {
    entityType: string;
    entityId: string;
    diff: Record<string, { from: unknown; to: unknown }>;
    actorUserId?: string | null;
    source?: string;
    requestId?: string | null;
  }): Promise<void> {
    await this.prisma.entityChange.create({
      data: {
        entityType: input.entityType,
        entityId: input.entityId,
        diff: toJson(redactAuditPayload(input.diff)) ?? {},
        actorUserId: input.actorUserId ?? null,
        source: input.source ?? 'system',
        requestId: input.requestId ?? null,
      },
    });
  }
}

function toJson(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === undefined || v === null) return undefined;
  return JSON.parse(
    JSON.stringify(v, (_k, val) => (typeof val === 'bigint' ? val.toString() : val)),
  ) as Prisma.InputJsonValue;
}
