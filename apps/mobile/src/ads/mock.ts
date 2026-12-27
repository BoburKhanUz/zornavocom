import type { AdClientPlacement, PlayerEntitlements, ServedAd } from '@zornavo/shared';
import { demoAudioUrl } from '@/api/mock/audio';
import { mockPersonaEntitlement } from '@/api/mock/persona';
import type { MobileAdsApi } from './api';

/**
 * Faqat mock rejim (EXPO_PUBLIC_USE_MOCKS=true): bepul foydalanuvchi, reklama yoqilgan, chastota 3 trek.
 * Haqiqiy rejimda chastota serverdan (`ad_frequency_tracks` → `adFrequencyTracks`).
 */
const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 120));
let seq = 0;

function ad(placement: AdClientPlacement): ServedAd {
  const token = `mock-ad-token-${Date.now().toString(36)}-${++seq}`;
  if (placement === 'audio_skip') {
    return {
      token,
      creativeId: uuid(1),
      campaignId: uuid(10),
      format: 'audio',
      placement: 'between_tracks',
      title: 'ZoʻrNavo Premium',
      body: 'Reklamasiz tinglash — 30 kun bepul',
      clickUrl: 'https://zornavo.com/premium',
      mediaUrl: demoAudioUrl(2),
      // assets/audio/demo-3.mp3 uzunligi (~19,5 s): teskari sanoq metadata yuklanganda sakramasin.
      durationMs: 19_500,
      skippableAfterMs: 5_000,
    };
  }
  return {
    token,
    creativeId: uuid(2),
    campaignId: uuid(10),
    format: 'banner',
    placement: 'home_banner',
    title: 'ZoʻrNavo Premium',
    body: 'Reklamasiz, oflayn va yuqori sifatda tinglang',
    clickUrl: 'https://zornavo.com/premium',
    mediaUrl: null,
    durationMs: null,
    skippableAfterMs: null,
  };
}

export function createMockAdsApi(): MobileAdsApi {
  return {
    entitlements: () => {
      // Persona (EXPO_PUBLIC_MOCK_PERSONA): Premium/sinov — reklamasiz.
      const persona = mockPersonaEntitlement();
      return wait<PlayerEntitlements>({
        ...persona,
        allFreeMode: false,
        maxQuality: persona.premium ? 'high' : 'normal',
        skipLimitPerHour: persona.premium ? null : 6,
        skipsRemaining: persona.premium ? null : 6,
        adsEnabled: !persona.premium,
        adFrequencyTracks: 3,
        offline: { allowed: false, maxDevices: 3, licenseDays: 30 },
        hideExplicit: false,
        oqimCanPlay: true,
        oqimCanTune: true,
      });
    },
    next: (placement) => wait({ ad: ad(placement), reason: null }),
    impression: () => wait({ recorded: true }),
    click: () => wait({ recorded: true, clickUrl: 'https://zornavo.com/premium' }),
    event: () => wait({ recorded: true }),
  };
}
