import {
  adEventResultSchema,
  adNextResultSchema,
  adTrackResultSchema,
  playerEntitlementsSchema,
  type AdClientPlacement,
  type AdEventInput,
  type AdNextResult,
  type PlayerEntitlements,
} from '@zornavo/shared';
import { createJsonRequest } from '@/lib/api/json-request';
import { getRuntimeConfig } from '@/lib/runtime-config';

export interface AdImpressionInput {
  token: string;
  viewedMs?: number;
  completed: boolean;
  skipped: boolean;
}

/** `/ads/*` va `/player/entitlements` klienti (kontrakt: `@zornavo/shared` contracts/listener). */
export interface AdsApi {
  entitlements(): Promise<PlayerEntitlements>;
  next(placement: AdClientPlacement): Promise<AdNextResult>;
  impression(input: AdImpressionInput): Promise<{ recorded: boolean }>;
  click(token: string): Promise<{ recorded: boolean; clickUrl?: string | null }>;
  /** Video reklama yakuni: `complete` | `skip` (impressiondan keyin, `POST /ads/events`). */
  event(input: AdEventInput): Promise<{ recorded: boolean }>;
}

export function createHttpAdsApi(baseUrl: string): AdsApi {
  const req = createJsonRequest(baseUrl);
  return {
    entitlements: () => req('/player/entitlements', { schema: playerEntitlementsSchema }),
    next: (placement) =>
      req(`/ads/next?placement=${encodeURIComponent(placement)}`, { schema: adNextResultSchema }),
    impression: (input) =>
      req('/ads/impressions', { method: 'POST', body: input, schema: adTrackResultSchema }),
    click: (token) =>
      req('/ads/clicks', { method: 'POST', body: { token }, schema: adTrackResultSchema }),
    event: (input) =>
      req('/ads/events', { method: 'POST', body: input, schema: adEventResultSchema }),
  };
}

let instance: AdsApi | null = null;

/** Mock rejimda (faqat dev/demo build) — namuna reklamalar, aks holda haqiqiy API. */
export function adsApi(): AdsApi {
  if (instance) return instance;
  const config = getRuntimeConfig();
  if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && config.useMocks) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    instance = (require('./ads-mock') as typeof import('./ads-mock')).createMockAdsApi();
  } else {
    instance = createHttpAdsApi(config.apiUrl);
  }
  return instance;
}

/** Testlar uchun. */
export function setAdsApiForTests(api: AdsApi | null): void {
  instance = api;
}
