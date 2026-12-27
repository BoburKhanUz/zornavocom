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
import { client } from '@/api';
import { env } from '@/lib/env';

export interface AdImpressionInput {
  token: string;
  viewedMs?: number;
  completed: boolean;
  skipped: boolean;
}

/** Mobil `/ads/*` va `/player/entitlements` klienti (kontrakt: `@zornavo/shared` contracts/listener). */
export interface MobileAdsApi {
  entitlements(): Promise<PlayerEntitlements>;
  next(placement: AdClientPlacement): Promise<AdNextResult>;
  impression(input: AdImpressionInput): Promise<{ recorded: boolean }>;
  click(token: string): Promise<{ recorded: boolean; clickUrl?: string | null }>;
  /** Video reklama yakuni (`complete` | `skip`) — impressiondan keyin. */
  event(input: AdEventInput): Promise<{ recorded: boolean }>;
}

function createHttp(): MobileAdsApi {
  return {
    entitlements: () =>
      client.get('/player/entitlements', { auth: 'required', schema: playerEntitlementsSchema }),
    next: (placement) =>
      client.get(`/ads/next?placement=${encodeURIComponent(placement)}`, {
        auth: 'required',
        schema: adNextResultSchema,
      }),
    impression: (input) =>
      client.post('/ads/impressions', input, { auth: 'required', schema: adTrackResultSchema }),
    click: (token) =>
      client.post('/ads/clicks', { token }, { auth: 'required', schema: adTrackResultSchema }),
    event: (input) =>
      client.post('/ads/events', input, { auth: 'required', schema: adEventResultSchema }),
  };
}

let instance: MobileAdsApi | null = null;
export function adsApi(): MobileAdsApi {
  if (!instance) {
    instance = env.useMocks
      ? // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('./mock') as typeof import('./mock')).createMockAdsApi()
      : createHttp();
  }
  return instance;
}
