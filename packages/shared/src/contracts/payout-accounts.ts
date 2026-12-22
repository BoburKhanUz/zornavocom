import { z } from 'zod';
import { PAYOUT_ACCOUNT_STATUSES } from '../domain-enums';

/**
 * SEC2-N10: to'lov rekvizitlarini (payout_accounts) admin tomonidan tekshirish.
 * Studio rekvizitlari `pending_verification` holatida yaratiladi; royalti to'lov eksporti faqat `verified` hisoblarni
 * oladi. Ruxsat: `payouts.execute`; qaror — step-up + audit. O'zi kiritgan rekvizitni tasdiqlab bo'lmaydi.
 *
 *   GET  /admin/payout-accounts?status=pending_verification&limit=50
 *   GET  /admin/payout-accounts/:id/details     (step-up, audit; to'liq rekvizit — tekshirish uchun)
 *   POST /admin/payout-accounts/:id/verify       { note? }
 *   POST /admin/payout-accounts/:id/reject       { reason }
 */
export const payoutAccountAdminQuerySchema = z.object({
  status: z.enum([...PAYOUT_ACCOUNT_STATUSES, 'all']).default('pending_verification'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const payoutAccountAdminSchema = z.object({
  id: z.string().uuid(),
  holderType: z.enum(['artist', 'label']),
  holderId: z.string().uuid(),
  /** Artist yoki leybl nomi. */
  holderDisplayName: z.string(),
  /** Hisob egasining (rekvizitdagi) ismi. */
  accountHolderName: z.string(),
  bankName: z.string().nullable(),
  type: z.enum(['bank_account', 'card']),
  accountMasked: z.string(),
  status: z.enum(PAYOUT_ACCOUNT_STATUSES),
  isDefault: z.boolean(),
  createdAt: z.string(),
  verifiedAt: z.string().nullable(),
  verifiedById: z.string().uuid().nullable(),
  /** Rad etilganda sabab (`POST .../reject { reason }`). */
  rejectionReason: z.string().nullable().default(null),
});
export type PayoutAccountAdmin = z.infer<typeof payoutAccountAdminSchema>;

/** To'liq rekvizitlar (faqat tekshiruvchi uchun, step-up + audit). */
export const payoutAccountAdminDetailsSchema = z.object({
  id: z.string().uuid(),
  accountNumber: z.string().nullable(),
  cardNumber: z.string().nullable(),
  mfo: z.string().nullable(),
  stir: z.string().nullable(),
  bankName: z.string().nullable(),
});
export type PayoutAccountAdminDetails = z.infer<typeof payoutAccountAdminDetailsSchema>;

export const payoutAccountVerifySchema = z.object({ note: z.string().trim().max(500).optional() });
export const payoutAccountRejectSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const PAYOUT_ACCOUNT_ERROR_CODES = {
  notPending: 'PAYOUT_ACCOUNT_NOT_PENDING',
  self: 'FOUR_EYES_SELF',
} as const;
