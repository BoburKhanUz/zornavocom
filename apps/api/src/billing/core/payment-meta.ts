import { z } from 'zod';

/** `payments.metadata` — billing uchun tiplangan qism. */
export const paymentMetaSchema = z
  .object({
    kind: z.enum(['new', 'renewal', 'change']),
    planPriceId: z.string().uuid(),
    returnTo: z.enum(['web', 'mobile']).default('web'),
    /** Promo `free_period`/`trial_days` qo'shimcha kunlari (to'lovli obunaga qo'shiladi). */
    extraDays: z.number().int().nonnegative().default(0),
    /** Tarif almashtirish: eski narx va hisoblangan kredit (tiyin, satr). */
    fromPlanPriceId: z.string().uuid().optional(),
    creditMinor: z.string().regex(/^\d+$/).optional(),
    /** Faollashtirib bo'lmadi (foydalanuvchida boshqa faol Premium) — admin qaytaradi. */
    activationConflict: z.boolean().optional(),
    /** Saqlangan karta bilan avtomatik yechish. */
    auto: z.boolean().optional(),
    redirectUrl: z.string().optional(),
    expiresAt: z.string().optional(),
  })
  .passthrough();
export type PaymentMeta = z.infer<typeof paymentMetaSchema>;

export function readPaymentMeta(raw: unknown): PaymentMeta | null {
  const r = paymentMetaSchema.safeParse(raw ?? {});
  return r.success ? r.data : null;
}

/** `subscriptions.metadata`. */
export const subscriptionMetaSchema = z
  .object({
    pendingChange: z.object({ planPriceId: z.string().uuid(), effectiveAt: z.string() }).optional(),
    lastReminderFor: z.string().optional(),
    retryCount: z.number().int().nonnegative().optional(),
    nextRetryAt: z.string().optional(),
  })
  .passthrough();
export type SubscriptionMeta = z.infer<typeof subscriptionMetaSchema>;
export function readSubMeta(raw: unknown): SubscriptionMeta {
  const r = subscriptionMetaSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}

/** JSON'ga BigInt'siz yozish. */
export function toJson<T>(v: T): T {
  return JSON.parse(
    JSON.stringify(v, (_k, val) => (typeof val === 'bigint' ? val.toString() : val)),
  ) as T;
}
