import { z } from 'zod';
import { PAYOUT_ACCOUNT_STATUSES, PAYOUT_REQUEST_STATUSES, PAYOUT_STATUSES } from '../domain-enums';
import { minorAmountSchema } from './royalty';

/**
 * I-1: studio chiqarib olish so'rovlarini (payout_requests) admin tomonidan ko'rib chiqish.
 * Hujjat: docs/PAYOUTS.md. Ruxsat: `payouts.execute`; qarorlar step-up + audit.
 *
 *   GET  /admin/payout-requests?status=open|pending|...|all&limit=50
 *   GET  /admin/payout-requests/:id                    — tafsilot: egasi, rekvizit, balans, tarix
 *   POST /admin/payout-requests/:id/approve { note? }  — to'rt ko'z so'rovi (`payouts.request`), 202
 *   POST /admin/payout-requests/:id/mark-paid { externalRef }
 *   POST /admin/payout-requests/:id/mark-failed { reason }
 *   POST /admin/payout-requests/:id/reject { reason }  — hold qaytariladi, egasiga bildirishnoma
 *
 * Holatlar: pending → (to'rt ko'z tasdig'i) processing → paid | failed; pending → rejected.
 * `approved` — tarixiy holat (eski yozuvlar), yangi oqimda tasdiq darhol `processing` (to'lov yaratiladi).
 */
export const PAYOUT_REQUEST_FILTERS = ['open', ...PAYOUT_REQUEST_STATUSES, 'all'] as const;
export type PayoutRequestFilter = (typeof PAYOUT_REQUEST_FILTERS)[number];
/** Hold hali ochiq (pul band) holatlar. */
export const OPEN_PAYOUT_REQUEST_STATUSES = ['pending', 'approved', 'processing'] as const;

/** To'rt ko'z amali: so'rovni tasdiqlash → aniq so'ralgan summaga to'lov (processing). */
export const PAYOUT_REQUEST_APPROVAL_ACTION = 'payouts.request';

export const adminPayoutRequestQuerySchema = z.object({
  status: z.enum(PAYOUT_REQUEST_FILTERS).default('open'),
  holderType: z.enum(['artist', 'label']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AdminPayoutRequestQuery = z.infer<typeof adminPayoutRequestQuerySchema>;

export const adminPayoutRequestAccountSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['bank_account', 'card']),
  accountMasked: z.string(),
  accountHolderName: z.string(),
  bankName: z.string().nullable(),
  status: z.enum(PAYOUT_ACCOUNT_STATUSES),
  /** Rekvizit hali egasining amaldagi (default, o'chirilmagan) hisobimi. */
  current: z.boolean(),
});

export const adminPayoutRequestPayoutSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(PAYOUT_STATUSES),
  amountMinor: minorAmountSchema,
  externalRef: z.string().nullable(),
  failureReason: z.string().nullable(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});

export const adminPayoutRequestSchema = z.object({
  id: z.string().uuid(),
  holderType: z.enum(['artist', 'label']),
  holderId: z.string().uuid(),
  holderName: z.string(),
  amountMinor: minorAmountSchema,
  currency: z.string(),
  status: z.enum(PAYOUT_REQUEST_STATUSES),
  createdAt: z.string(),
  requestedBy: z.object({ id: z.string().uuid(), displayName: z.string() }),
  account: adminPayoutRequestAccountSchema,
  reviewedAt: z.string().nullable(),
  reviewedBy: z.object({ id: z.string().uuid(), displayName: z.string() }).nullable(),
  rejectionReason: z.string().nullable(),
  payout: adminPayoutRequestPayoutSchema.nullable(),
  /** Ochiq to'rt ko'z so'rovi (`payouts.request`) — boshqa admin tasdiqlashi kutilmoqda. */
  pendingApproval: z
    .object({
      id: z.string(),
      requestedBy: z.string().uuid(),
      requestedByName: z.string(),
      requestedAt: z.string(),
    })
    .nullable(),
});
export type AdminPayoutRequest = z.infer<typeof adminPayoutRequestSchema>;

export const adminPayoutRequestHistoryItemSchema = z.object({
  kind: z.enum(['request', 'payout']),
  id: z.string().uuid(),
  amountMinor: minorAmountSchema,
  status: z.string(),
  createdAt: z.string(),
  externalRef: z.string().nullable(),
});

export const adminPayoutRequestDetailSchema = adminPayoutRequestSchema.extend({
  balance: z.object({
    /** Ledger bo'yicha mavjud (ochiq hold'lar allaqachon ayirilgan). */
    availableMinor: minorAmountSchema,
    /** Royalti escrow (takedown/claim hold). */
    heldMinor: minorAmountSchema,
    /** Paket eksportidagi (so'rovsiz) hali to'lanmagan to'lovlar. */
    inFlightMinor: minorAmountSchema,
    /** Ochiq so'rovlar hold'i (shu so'rov ham kiradi). */
    openRequestsMinor: minorAmountSchema,
  }),
  history: z.array(adminPayoutRequestHistoryItemSchema),
});
export type AdminPayoutRequestDetail = z.infer<typeof adminPayoutRequestDetailSchema>;

export const adminPayoutRequestApproveSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export const adminPayoutRequestMarkPaidSchema = z.object({
  externalRef: z.string().trim().min(1).max(255),
});
export const adminPayoutRequestReasonSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const PAYOUT_REQUEST_ERROR_CODES = {
  notPending: 'PAYOUT_REQUEST_NOT_PENDING',
  notProcessing: 'PAYOUT_REQUEST_NOT_PROCESSING',
  accountNotVerified: 'PAYOUT_ACCOUNT_NOT_VERIFIED',
  self: 'FOUR_EYES_SELF',
} as const;
