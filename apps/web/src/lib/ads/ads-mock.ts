import type {
  AdClientPlacement,
  AdNextResult,
  PlayerEntitlements,
  ServedAd,
} from '@zornavo/shared';
import type { AdsApi } from './ads-api';

/**
 * Faqat dev/demo build (mock rejim). `localStorage['zv-ads-mock']`: `{ premium?: boolean, adsEnabled?: boolean,
 * frequency?: number }` — standart: bepul foydalanuvchi, reklama yoqilgan (namoyish uchun), chastota 3 trek.
 * Haqiqiy rejimda chastota faqat serverda (`ad_frequency_tracks`).
 */
export const ADS_MOCK_KEY = 'zv-ads-mock';
interface MockAdsState {
  premium?: boolean;
  adsEnabled?: boolean;
  frequency?: number;
}
export function readAdsMock(): MockAdsState {
  try {
    return JSON.parse(localStorage.getItem(ADS_MOCK_KEY) ?? '{}') as MockAdsState;
  } catch {
    return {};
  }
}

let tracksSince = 0;
/** Mock stream uchun: server `adDue` hisobini taqlid qiladi. */
export function mockAdDue(): boolean {
  const s = readAdsMock();
  if (s.premium || s.adsEnabled === false) return false;
  tracksSince++;
  return tracksSince >= (s.frequency ?? 3);
}

let videoPlaysSince = 0;
/**
 * Mock `POST /videos/:id/play` uchun pre-roll (server `video_ad_every_n_views` hisobini taqlid qiladi;
 * `localStorage['zv-ads-mock'].videoEvery`, standart 1 — namoyish uchun har HLS klipda). Fayl:
 * `/mock-ads/preroll.mp4` (repo'da yo'q — e2e/skrinshotlarda Playwright `route` bilan beriladi; bo'lmasa reklama o'tkaziladi).
 */
export function mockVideoAd(): ServedAd | null {
  const s = readAdsMock() as MockAdsState & { videoEvery?: number };
  if (s.premium || s.adsEnabled === false) return null;
  const every = s.videoEvery ?? 1;
  if (every <= 0) return null;
  videoPlaysSince++;
  if (videoPlaysSince < every) return null;
  videoPlaysSince = 0;
  const origin = typeof location !== 'undefined' ? location.origin : 'http://localhost:3000';
  return {
    token: token(),
    creativeId: uuid(4),
    campaignId: uuid(10),
    format: 'video',
    placement: 'video_preroll',
    title: 'ZoʻrNavo Premium',
    body: 'Kliplarni reklamasiz koʻring',
    clickUrl: 'https://zornavo.com/premium',
    mediaUrl: `${origin}/mock-ads/preroll.mp4`,
    durationMs: 15_000,
    skippableAfterMs: 5_000,
  };
}

const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const delay = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 120));
let seq = 0;
const token = () => `mock-ad-token-${Date.now().toString(36)}-${++seq}`;

function ad(placement: AdClientPlacement): ServedAd {
  const origin = typeof location !== 'undefined' ? location.origin : 'http://localhost:3000';
  if (placement === 'audio_skip') {
    return {
      token: token(),
      creativeId: uuid(1),
      campaignId: uuid(10),
      format: 'audio',
      placement: 'between_tracks',
      title: 'ZoʻrNavo Premium',
      body: 'Reklamasiz tinglash — 30 kun bepul',
      clickUrl: 'https://zornavo.com/premium',
      mediaUrl: `${origin}/audio/demo-1/index.m3u8`,
      durationMs: 15_000,
      skippableAfterMs: 5_000,
    };
  }
  return {
    token: token(),
    creativeId: uuid(placement === 'banner' ? 2 : 3),
    campaignId: uuid(10),
    format: placement === 'banner' ? 'banner' : 'player_cover',
    placement: placement === 'banner' ? 'home_banner' : 'player_cover',
    title: 'ZoʻrNavo Premium',
    body: 'Reklamasiz, oflayn va yuqori sifatda tinglang',
    clickUrl: 'https://zornavo.com/premium',
    mediaUrl: `${origin}/covers/album-${placement === 'banner' ? 3 : 7}.svg`,
    durationMs: null,
    skippableAfterMs: null,
  };
}

export function createMockAdsApi(): AdsApi {
  const reason = (): AdNextResult['reason'] => {
    const s = readAdsMock();
    return s.premium ? 'premium' : s.adsEnabled === false ? 'ads_disabled' : null;
  };
  return {
    entitlements: () => {
      const s = readAdsMock();
      const e: PlayerEntitlements = {
        premium: Boolean(s.premium),
        allFreeMode: false,
        maxQuality: s.premium ? 'high' : 'normal',
        skipLimitPerHour: s.premium ? null : 6,
        skipsRemaining: s.premium ? null : 6,
        adsEnabled: s.adsEnabled !== false,
        offline: { allowed: Boolean(s.premium), maxDevices: 3, licenseDays: 30 },
        hideExplicit: false,
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        ...(require('../api/mock/oqim') as typeof import('../api/mock/oqim')).mockOqimCapabilities(
          null,
        ),
      };
      return delay(e);
    },
    next: (placement) => {
      const r = reason();
      if (r) return delay({ ad: null, reason: r });
      if (placement === 'audio_skip') tracksSince = 0;
      return delay({ ad: ad(placement), reason: null });
    },
    impression: () => delay({ recorded: true }),
    click: () => delay({ recorded: true, clickUrl: 'https://zornavo.com/premium' }),
    event: () => delay({ recorded: true }),
  };
}
