import {
  presaleCardSchema,
  presaleCheckoutResponseSchema,
  presalePreviewGrantSchema,
  presalePublicViewSchema,
  presalePurchaseStatusSchema,
  presaleReminderSchema,
  presaleTracksSchema,
  supporterBadgesSchema,
  type CheckoutProvider,
  type PresaleCard,
  type PresaleCheckoutResponse,
  type PresalePreviewGrant,
  type PresalePublicView,
  type PresalePurchaseStatusView,
  type SupporterBadge,
  type TrackSummary,
} from '@zornavo/shared';
import { z } from 'zod';
import { createJsonRequest } from '@/lib/api/json-request';
import { getRuntimeConfig } from '@/lib/runtime-config';

/** "Erta tinglash" API klienti (kontrakt: `@zornavo/shared` contracts/presale). Web — doim mahalliy provayderlar. */
export interface PresaleApi {
  view(id: string): Promise<PresalePublicView>;
  premieres(): Promise<PresaleCard[]>;
  byAlbum(albumId: string): Promise<string | null>;
  preview(id: string): Promise<PresalePreviewGrant>;
  /** Xaridor/jamoa uchun relizning treklari (audio URL'siz; ijro `tracks/:id/stream` orqali). */
  tracks(id: string): Promise<TrackSummary[]>;
  checkout(
    id: string,
    input: { provider: CheckoutProvider; payMoreUzs: number },
  ): Promise<PresaleCheckoutResponse>;
  purchase(purchaseId: string): Promise<PresalePurchaseStatusView>;
  remind(id: string, on: boolean): Promise<{ reminded: boolean }>;
  myBadges(q?: { trackId?: string; albumId?: string }): Promise<SupporterBadge[]>;
  userBadges(userId: string): Promise<SupporterBadge[]>;
}

export function createHttpPresaleApi(baseUrl: string): PresaleApi {
  const req = createJsonRequest(baseUrl);
  const id = encodeURIComponent;
  return {
    view: (pid) => req(`/presales/${id(pid)}?platform=web`, { schema: presalePublicViewSchema }),
    premieres: async () =>
      (
        await req('/presales/premieres', {
          schema: z.object({ items: z.array(presaleCardSchema) }),
        })
      ).items,
    byAlbum: async (albumId) =>
      (
        await req(`/presales/by-album/${id(albumId)}`, {
          schema: z.object({ id: z.string().nullable() }),
        })
      ).id,
    preview: (pid) =>
      req(`/presales/${id(pid)}/preview`, {
        method: 'POST',
        body: {},
        schema: presalePreviewGrantSchema,
      }),
    tracks: async (pid) =>
      (await req(`/presales/${id(pid)}/tracks`, { schema: presaleTracksSchema })).items,
    checkout: (pid, input) =>
      req(`/presales/${id(pid)}/checkout`, {
        method: 'POST',
        body: { ...input, returnTo: 'web', platform: 'web' },
        schema: presaleCheckoutResponseSchema,
      }),
    purchase: (purchaseId) =>
      req(`/presales/purchases/${id(purchaseId)}`, { schema: presalePurchaseStatusSchema }),
    remind: (pid, on) =>
      req(`/presales/${id(pid)}/remind`, {
        method: on ? 'POST' : 'DELETE',
        ...(on ? { body: {} } : {}),
        schema: presaleReminderSchema,
      }),
    myBadges: async (q = {}) => {
      const qs = new URLSearchParams(
        Object.entries(q).filter(([, v]) => v) as [string, string][],
      ).toString();
      return (
        await req(`/me/supporter-badges${qs ? `?${qs}` : ''}`, { schema: supporterBadgesSchema })
      ).items;
    },
    userBadges: async (userId) =>
      (await req(`/users/${id(userId)}/supporter-badges`, { schema: supporterBadgesSchema })).items,
  };
}

let instance: PresaleApi | null = null;

/** Mock rejimda (faqat dev/demo build) — namuna ma'lumotlar, aks holda haqiqiy API. */
export function presaleApi(): PresaleApi {
  if (instance) return instance;
  const config = getRuntimeConfig();
  if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && config.useMocks) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    instance = (require('./mock') as typeof import('./mock')).createMockPresaleApi();
  } else {
    instance = createHttpPresaleApi(config.apiUrl);
  }
  return instance;
}

export const presaleKeys = {
  view: (id: string) => ['presale', id] as const,
  premieres: ['presale', 'premieres'] as const,
  byAlbum: (albumId: string) => ['presale', 'by-album', albumId] as const,
  purchase: (id: string) => ['presale', 'purchase', id] as const,
  tracks: (id: string) => ['presale', 'tracks', id] as const,
  myBadges: (q: { trackId?: string; albumId?: string }) => ['presale', 'badges', 'me', q] as const,
  userBadges: (userId: string) => ['presale', 'badges', userId] as const,
};

/** "Ko'proq to'lash": tanlangan ko'paytiruvchi yoki o'z summasi → narxdan tashqari qo'shimcha (so'm), chegaralangan. */
export function payMoreExtra(
  priceUzs: number,
  maxExtraUzs: number,
  choice:
    { kind: 'base' } | { kind: 'multiplier'; n: number } | { kind: 'custom'; totalUzs: number },
): number {
  const raw =
    choice.kind === 'base'
      ? 0
      : choice.kind === 'multiplier'
        ? priceUzs * (choice.n - 1)
        : Math.round(choice.totalUzs) - priceUzs;
  return Math.max(0, Math.min(maxExtraUzs, Number.isFinite(raw) ? raw : 0));
}

/** Premyeragacha qolgan vaqt (kun/soat/daqiqa/soniya). */
export function countdownParts(
  targetIso: string,
  now = Date.now(),
): { d: number; h: number; m: number; s: number; done: boolean } {
  const ms = Math.max(0, Date.parse(targetIso) - now);
  const total = Math.floor(ms / 1000);
  return {
    d: Math.floor(total / 86_400),
    h: Math.floor((total % 86_400) / 3600),
    m: Math.floor((total % 3600) / 60),
    s: total % 60,
    done: ms === 0,
  };
}
