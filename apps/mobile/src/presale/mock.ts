import type {
  PresaleCard,
  PresalePublicView,
  PresalePurchaseChannel,
  PresalePurchaseStatusView,
} from '@zornavo/shared';
import { ApiError } from '@/api/errors';
import { TRACKS, streamUrlFor } from '@/api/mock/data';
import type { MobilePresaleApi } from './api';

/**
 * Faqat mock rejim (EXPO_PUBLIC_USE_MOCKS=true): xotiradagi "Erta tinglash" namunasi. Kanal — mock'da platformadan
 * qat'i nazar `EXPO_PUBLIC_PRESALE_MOCK_CHANNEL` (local | apple_iap | google_play | web_only; standart local) bilan
 * tanlanadi, barcha holatlarni bitta qurilmada ko'rish uchun.
 */
const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
export const MOCK_PRESALE_ID = uuid(1);
const TRACK = TRACKS[0]!;
const ALBUM_ID = TRACK.album?.id ?? uuid(11);
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));
const PREMIERE_MS = 3 * 86_400_000 + 7 * 3_600_000 + 42 * 60_000;

const CHANNELS: readonly PresalePurchaseChannel[] = [
  'apple_iap',
  'google_play',
  'local',
  'web_only',
];
const mockChannel = (): PresalePurchaseChannel => {
  const v = process.env.EXPO_PUBLIC_PRESALE_MOCK_CHANNEL as PresalePurchaseChannel | undefined;
  return v && CHANNELS.includes(v) ? v : 'local';
};

export function createMockPresaleApi(
  channel: PresalePurchaseChannel = mockChannel(),
): MobilePresaleApi {
  const premiereAt = iso(PREMIERE_MS);
  const state = { purchased: false, reminded: false };
  const view = (): PresalePublicView => ({
    id: MOCK_PRESALE_ID,
    status: 'live',
    album: {
      id: ALBUM_ID,
      slug: 'yangi-tong',
      title: 'Yangi tong',
      type: 'single',
      coverUrl: TRACK.coverUrl,
      trackCount: 1,
    },
    artist: {
      id: TRACK.artists[0]!.id,
      name: TRACK.artists[0]!.name,
      slug: TRACK.artists[0]!.slug ?? null,
    },
    previewTrack: { id: TRACK.id, title: 'Yangi tong', durationMs: TRACK.durationSec * 1000 },
    priceUzs: 15_000,
    effectivePriceUzs: 15_000,
    allowPayMore: channel === 'local',
    payMoreMultipliers: [2, 3],
    payMoreMaxUzs: 135_000,
    startsAt: iso(-2 * 86_400_000),
    premiereAt,
    previewSeconds: 30,
    supportersCount: 1287 + (state.purchased ? 1 : 0),
    me: {
      purchased: state.purchased,
      supporterNumber: state.purchased ? 1288 : null,
      reminded: state.reminded,
      isOwner: false,
    },
    purchase: {
      channel,
      providers: channel === 'local' ? ['click', 'payme', 'uzum', 'card'] : [],
      storeProductId:
        channel === 'apple_iap'
          ? 'com.zornavo.presale.tier15000'
          : channel === 'google_play'
            ? 'presale_tier_15000'
            : null,
    },
  });
  const status = (purchaseId: string): PresalePurchaseStatusView => ({
    purchaseId,
    presaleId: MOCK_PRESALE_ID,
    albumId: ALBUM_ID,
    status: state.purchased ? 'paid' : 'pending',
    supporterNumber: state.purchased ? 1288 : null,
    amountUzs: 15_000,
    fiscalReceiptUrl: null,
  });
  const cards = (): PresaleCard[] => [
    {
      id: MOCK_PRESALE_ID,
      albumId: ALBUM_ID,
      albumSlug: 'yangi-tong',
      title: 'Yangi tong',
      artistName: TRACK.artists[0]!.name,
      artistId: TRACK.artists[0]!.id,
      coverUrl: TRACK.coverUrl,
      priceUzs: 15_000,
      status: 'live',
      startsAt: iso(-2 * 86_400_000),
      premiereAt,
      supportersCount: 1287,
    },
  ];
  const paid = () => {
    state.purchased = true;
    return wait(status(uuid(41)));
  };
  return {
    view: (id) =>
      id === MOCK_PRESALE_ID
        ? wait(view())
        : Promise.reject(new ApiError(404, 'PRESALE_NOT_FOUND', 'Not found')),
    premieres: () => wait(cards()),
    preview: () =>
      wait({
        url: streamUrlFor(TRACK.id),
        type: 'hls' as const,
        durationSec: 30,
        expiresAt: iso(120_000),
        trackId: TRACK.id,
        keyToken: { token: 'mock-key-token-000000000000', expiresAt: iso(300_000) },
      }),
    tracks: () =>
      state.purchased
        ? wait([{ ...TRACK, title: 'Yangi tong' }])
        : Promise.reject(new ApiError(403, 'FORBIDDEN', 'Forbidden')),
    checkout: async () => {
      // Mock: "bank sahifasi" darhol to'langan deb hisoblanadi; qaytish ekrani holatni so'raydi.
      state.purchased = true;
      return wait({
        kind: 'redirect' as const,
        purchaseId: uuid(41),
        paymentId: uuid(51),
        provider: 'click' as const,
        redirectUrl: `http://localhost:8081/presale/return?purchaseId=${uuid(41)}`,
        amountMinor: 1_500_000,
        currency: 'UZS',
        expiresAt: iso(900_000),
      });
    },
    purchase: (purchaseId) => wait(status(purchaseId)),
    verifyApple: () => paid(),
    verifyGoogle: () => paid(),
    remind: (_id, on) => {
      state.reminded = on;
      return wait({ reminded: on });
    },
  };
}
