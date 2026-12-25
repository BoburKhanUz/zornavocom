import type { ApprovalRequest, ApprovalStatus } from '@prisma/client';

/** Tasdiq so'rovi amal qilish muddati. */
export const APPROVAL_TTL_MS = 72 * 3600 * 1000;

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
  /** I-2: yagona super admin o'zi tasdiqlagan (bootstrap). */
  bootstrap: boolean;
  /** I-6: entity foydalanuvchi bo'lsa uning nomi. */
  entityLabel?: string | null;
  /** Faqat tasdiqlash javobida (bir marta): amal natijasi. */
  result?: unknown;
}

function summaryOf(r: ApprovalRequest): string {
  if (r.actionType === 'settings.update') return `Sozlama: ${r.entityId}`;
  if (r.actionType === 'integrations.update') return `Integratsiya: ${r.entityId}`;
  return r.actionType;
}

/**
 * Klientga qaytariladigan payload. `integrations.update` uchun shifrlangan qiymatlar (`valuesEnc`) HECH QACHON
 * chiqmaydi — faqat qaysi maydonlar o'zgarishi.
 */
function publicPayload(r: ApprovalRequest): unknown {
  if (r.actionType === 'integrations.update') {
    const p = (r.payload ?? {}) as {
      integration?: unknown;
      changedFields?: unknown;
      clearedFields?: unknown;
    };
    return {
      integration: p.integration ?? r.entityId,
      changedFields: p.changedFields ?? [],
      clearedFields: p.clearedFields ?? [],
    };
  }
  return r.payload;
}

export function approvalView(r: ApprovalRequest): ApprovalView {
  return {
    id: r.id,
    action: r.actionType,
    summary: summaryOf(r),
    entityType: r.entityType,
    entityId: r.entityId,
    payload: publicPayload(r),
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
    bootstrap: r.bootstrap,
  };
}
