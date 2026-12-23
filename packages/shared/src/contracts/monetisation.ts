import { z } from 'zod';
import { CHECKOUT_RETURN_TARGETS, paymentMethodViewSchema } from './billing';

/**
 * Monetizatsiya (W30): karta biriktirish (Octo tokenizatsiyasi) va reklama klient yordamchilari.
 *
 * Karta biriktirish — faqat provayderning hosted sahifasi orqali: klient karta raqamini hech qachon
 * ko'rmaydi/yubormaydi. Oqim: `POST /billing/payment-methods/octo/bind` → `{ redirectUrl, bindId }` →
 * foydalanuvchi Octo sahifasida kartani kiritadi (3-D Secure / SMS) → Octo `bind_notify_url` ga token yuboradi →
 * klient qaytish sahifasida `GET /billing/payment-methods/octo/bind/:bindId` bilan holatni so'raydi.
 */
export const cardBindStartRequestSchema = z.object({
  makeDefault: z.boolean().default(true),
  returnTo: z.enum(CHECKOUT_RETURN_TARGETS).default('web'),
});
export type CardBindStartRequest = z.infer<typeof cardBindStartRequestSchema>;

/** Biriktirish sessiyasi identifikatori (server yaratadi, 32 belgili base64url). */
export const cardBindIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/);

export const cardBindStartResponseSchema = z.object({
  bindId: cardBindIdSchema,
  /** Provayderning hosted karta sahifasi (https). */
  redirectUrl: z.string().url(),
  expiresAt: z.string().datetime({ offset: true }),
});
export type CardBindStartResponse = z.infer<typeof cardBindStartResponseSchema>;

export const CARD_BIND_STATUSES = ['pending', 'succeeded', 'failed'] as const;
export type CardBindStatus = (typeof CARD_BIND_STATUSES)[number];

export const cardBindStatusSchema = z.object({
  bindId: cardBindIdSchema,
  status: z.enum(CARD_BIND_STATUSES),
  method: paymentMethodViewSchema.nullable(),
  failureCode: z.string().nullable(),
});
export type CardBindStatusView = z.infer<typeof cardBindStatusSchema>;

/** Karta biriktirish xato kodlari (`apiErrorSchema.code`). */
export const CARD_BIND_ERROR_CODES = {
  sessionNotFound: 'CARD_BIND_NOT_FOUND',
} as const;

// ---------- Reklama: klient tomonidagi qaror ----------

/**
 * Reklama so'rash kerakmi — klientda tejamkor oldindan tekshiruv (server baribir premium/ads_enabled ni tekshiradi).
 * `GET /player/entitlements` javobidan: premium yoki `adsEnabled=false` (ishga tushishda bepul rejim) — reklama yo'q.
 */
export function adsAllowed(e: { premium: boolean; adsEnabled: boolean; allFreeMode?: boolean } | null | undefined): boolean {
  if (!e) return false;
  return !e.premium && !e.allFreeMode && e.adsEnabled;
}

/** Reklama bosilganda ochiladigan havola xavfsizmi (faqat http/https; javascript:/data: — yo'q). */
export function isSafeAdClickUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
