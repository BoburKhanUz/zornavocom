import {
  presaleCardSchema,
  presaleCheckoutResponseSchema,
  presalePreviewGrantSchema,
  presalePublicViewSchema,
  presalePurchaseStatusSchema,
  presaleReminderSchema,
  presaleTracksSchema,
  type CheckoutProvider,
  type PresaleCard,
  type PresaleCheckoutResponse,
  type PresaleClientPlatform,
  type PresalePreviewGrant,
  type PresalePublicView,
  type PresalePurchaseStatusView,
  type TrackSummary,
} from '@zornavo/shared';
import { z } from 'zod';
import { client } from '@/api';
import { env } from '@/lib/env';

/**
 * Mobil "Erta tinglash" klienti (kontrakt `@zornavo/shared` contracts/presale). Har so'rovda platforma beriladi —
 * server `presale_channel_*` sozlamasidan sotib olish kanalini (apple_iap / google_play / local / web_only) qaytaradi.
 */
export interface MobilePresaleApi {
  view(id: string, platform: PresaleClientPlatform): Promise<PresalePublicView>;
  premieres(): Promise<PresaleCard[]>;
  preview(id: string): Promise<PresalePreviewGrant>;
  tracks(id: string): Promise<TrackSummary[]>;
  checkout(
    id: string,
    input: { provider: CheckoutProvider; payMoreUzs: number; platform: PresaleClientPlatform },
    idempotencyKey: string,
  ): Promise<PresaleCheckoutResponse>;
  purchase(purchaseId: string): Promise<PresalePurchaseStatusView>;
  /** StoreKit 2 `jwsRepresentation` — server Apple imzosi va sertifikat zanjirini tekshiradi. */
  verifyApple(id: string, signedTransaction: string): Promise<PresalePurchaseStatusView>;
  /** Play Billing purchase token — server Google Play Developer API orqali tekshiradi va tasdiqlaydi (acknowledge). */
  verifyGoogle(
    id: string,
    productId: string,
    purchaseToken: string,
  ): Promise<PresalePurchaseStatusView>;
  remind(id: string, on: boolean): Promise<{ reminded: boolean }>;
}

const enc = encodeURIComponent;

export function createHttpPresaleApi(): MobilePresaleApi {
  return {
    view: (id, platform) =>
      client.get(`/presales/${enc(id)}?platform=${platform}`, {
        auth: 'optional',
        schema: presalePublicViewSchema,
      }),
    premieres: async () =>
      (
        await client.get('/presales/premieres', {
          auth: 'optional',
          schema: z.object({ items: z.array(presaleCardSchema) }),
        })
      ).items,
    preview: (id) =>
      client.post(
        `/presales/${enc(id)}/preview`,
        {},
        { auth: 'optional', schema: presalePreviewGrantSchema },
      ),
    tracks: async (id) =>
      (
        await client.get(`/presales/${enc(id)}/tracks`, {
          auth: 'required',
          schema: presaleTracksSchema,
        })
      ).items,
    checkout: (id, input, key) =>
      client.post(
        `/presales/${enc(id)}/checkout`,
        { ...input, returnTo: 'mobile' },
        {
          auth: 'required',
          schema: presaleCheckoutResponseSchema,
          headers: { 'Idempotency-Key': key },
        },
      ),
    purchase: (purchaseId) =>
      client.get(`/presales/purchases/${enc(purchaseId)}`, {
        auth: 'required',
        schema: presalePurchaseStatusSchema,
      }),
    verifyApple: (id, signedTransaction) =>
      client.post(
        `/presales/${enc(id)}/store/apple`,
        { signedTransaction },
        { auth: 'required', schema: presalePurchaseStatusSchema },
      ),
    verifyGoogle: (id, productId, purchaseToken) =>
      client.post(
        `/presales/${enc(id)}/store/google`,
        { productId, purchaseToken },
        { auth: 'required', schema: presalePurchaseStatusSchema },
      ),
    remind: (id, on) =>
      on
        ? client.post(
            `/presales/${enc(id)}/remind`,
            {},
            { auth: 'required', schema: presaleReminderSchema },
          )
        : client.del(`/presales/${enc(id)}/remind`, {
            auth: 'required',
            schema: presaleReminderSchema,
          }),
  };
}

let instance: MobilePresaleApi | null = null;
export function presaleApi(): MobilePresaleApi {
  if (!instance) {
    instance = env.useMocks
      ? // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('./mock') as typeof import('./mock')).createMockPresaleApi()
      : createHttpPresaleApi();
  }
  return instance;
}

export const presaleKeys = {
  view: (id: string) => ['presale', id] as const,
  premieres: ['presale', 'premieres'] as const,
  purchase: (id: string) => ['presale', 'purchase', id] as const,
  tracks: (id: string) => ['presale', 'tracks', id] as const,
};

/** "Ko'proq to'lash" qo'shimchasi (so'm): ×2 / ×3 yoki o'z summasi; `maxExtra` dan oshmaydi. */
export function payMoreExtra(
  price: number,
  maxExtra: number,
  choice: { multiplier?: number; custom?: number } | null,
): number {
  if (!choice) return 0;
  const extra = choice.multiplier
    ? price * (choice.multiplier - 1)
    : Math.max(0, Math.floor(choice.custom ?? 0));
  return Math.min(extra, maxExtra);
}

/** Premyeragacha qolgan vaqt (kun/soat/daqiqa/soniya); o'tgan bo'lsa null. */
export function countdownParts(
  iso: string,
  now: number,
): { d: number; h: number; m: number; s: number } | null {
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const sec = Math.floor(ms / 1000);
  return {
    d: Math.floor(sec / 86_400),
    h: Math.floor((sec % 86_400) / 3600),
    m: Math.floor((sec % 3600) / 60),
    s: sec % 60,
  };
}

/** Bank/hamyon sahifalari faqat https (mock rejimda localhost). */
export function isSafeCheckoutUrl(url: string): boolean {
  return (
    /^https:\/\//i.test(url) || (env.useMocks && /^http:\/\/(localhost|127\.0\.0\.1)/.test(url))
  );
}
