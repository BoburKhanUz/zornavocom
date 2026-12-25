import type {
  PresaleCard,
  PresalePublicView,
  PresalePurchaseStatusView,
  SupporterBadge,
} from '@zornavo/shared';
import { ApiError } from '@/lib/api/errors';
import { mockCover } from '@/lib/api/mock/covers';
import { ids } from '@/lib/api/mock/seed';
import type { PresaleApi } from './presale-api';

/**
 * Faqat dev/demo build (mock rejim): "Erta tinglash" namuna ma'lumotlari. Holat `localStorage['zv-presale-mock']`:
 * `{ purchased?: boolean, reminded?: boolean }`. Preview — demo HLS (shifrlanmagan namunaviy segmentlar).
 */
const KEY = 'zv-presale-mock';
const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
export const MOCK_PRESALE_ID = uuid(1);
const ALBUM_ID = uuid(11);
// Mock katalogdagi mavjud trek — ijro (mock `stream`) ishlashi uchun.
const TRACK_ID = ids.track(1);
const delay = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

interface MockState {
  purchased?: boolean;
  reminded?: boolean;
}
const read = (): MockState => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as MockState;
  } catch {
    return {};
  }
};
const write = (s: MockState) => localStorage.setItem(KEY, JSON.stringify({ ...read(), ...s }));

// Premyera — har doim 3 kun 7 soat oldinda (skrinshot va demo barqaror).
const PREMIERE_MS = 3 * 86_400_000 + 7 * 3_600_000 + 42 * 60_000;

function view(): PresalePublicView {
  const s = read();
  return {
    id: MOCK_PRESALE_ID,
    status: 'live',
    album: {
      id: ALBUM_ID,
      slug: 'yangi-tong',
      title: 'Yangi tong',
      type: 'single',
      coverUrl: mockCover(ALBUM_ID),
      trackCount: 1,
    },
    artist: { id: uuid(31), name: 'Shahzoda', slug: 'shahzoda' },
    previewTrack: { id: TRACK_ID, title: 'Yangi tong', durationMs: 214_000 },
    priceUzs: 15_000,
    effectivePriceUzs: 15_000,
    allowPayMore: true,
    payMoreMultipliers: [2, 3],
    payMoreMaxUzs: 135_000,
    startsAt: iso(-2 * 86_400_000),
    premiereAt: iso(PREMIERE_MS),
    previewSeconds: 30,
    supportersCount: 1287 + (s.purchased ? 1 : 0),
    me: {
      purchased: Boolean(s.purchased),
      supporterNumber: s.purchased ? 1288 : null,
      reminded: Boolean(s.reminded),
      isOwner: false,
    },
    purchase: {
      channel: 'local',
      providers: ['click', 'payme', 'uzum', 'card'],
      storeProductId: null,
    },
  };
}

const CARDS = (): PresaleCard[] => [
  {
    id: MOCK_PRESALE_ID,
    albumId: ALBUM_ID,
    albumSlug: 'yangi-tong',
    title: 'Yangi tong',
    artistName: 'Shahzoda',
    coverUrl: mockCover(ALBUM_ID),
    priceUzs: 15_000,
    status: 'live',
    startsAt: iso(-2 * 86_400_000),
    premiereAt: iso(PREMIERE_MS),
    supportersCount: 1287,
  },
  {
    id: uuid(2),
    albumId: uuid(12),
    albumSlug: 'samarqand',
    title: 'Samarqand kechalari',
    artistName: 'Ozodbek Nazarbekov',
    coverUrl: mockCover(uuid(12)),
    priceUzs: 20_000,
    status: 'live',
    startsAt: iso(-86_400_000),
    premiereAt: iso(6 * 86_400_000),
    supportersCount: 642,
  },
  {
    id: uuid(3),
    albumId: uuid(13),
    albumSlug: 'yulduzlar',
    title: 'Yulduzlar',
    artistName: 'Konsta',
    coverUrl: mockCover(uuid(13)),
    priceUzs: 10_000,
    status: 'approved',
    startsAt: iso(86_400_000),
    premiereAt: iso(9 * 86_400_000),
    supportersCount: 0,
  },
];

export function createMockPresaleApi(): PresaleApi {
  return {
    view: (id) =>
      id === MOCK_PRESALE_ID
        ? delay(view())
        : Promise.reject(
            new ApiError({ statusCode: 404, code: 'PRESALE_NOT_FOUND', message: 'Not found' }),
          ),
    premieres: () => delay(CARDS()),
    byAlbum: (albumId) => delay(albumId === ALBUM_ID ? MOCK_PRESALE_ID : null),
    preview: () =>
      delay({
        url: `${location.origin}/audio/demo-1/index.m3u8`,
        type: 'hls' as const,
        durationSec: 30,
        expiresAt: iso(120_000),
        trackId: TRACK_ID,
        keyToken: { token: 'mock', expiresAt: iso(300_000) },
      }),
    tracks: () =>
      delay([
        {
          id: TRACK_ID,
          title: 'Yangi tong',
          durationSec: 214,
          explicit: false,
          coverUrl: mockCover(ALBUM_ID),
          artists: [
            { id: uuid(31), name: 'Shahzoda', slug: 'shahzoda', avatarUrl: null, verified: true },
          ],
          album: { id: ALBUM_ID, title: 'Yangi tong' },
          playCount: 0,
        },
      ]),
    checkout: async () => {
      write({ purchased: true });
      return delay({
        kind: 'redirect' as const,
        purchaseId: uuid(41),
        paymentId: uuid(51),
        provider: 'click' as const,
        redirectUrl: `${location.origin}/presale/return?purchaseId=${uuid(41)}`,
        amountMinor: 1_500_000,
        currency: 'UZS',
        expiresAt: iso(900_000),
      });
    },
    purchase: (purchaseId): Promise<PresalePurchaseStatusView> =>
      delay({
        purchaseId,
        presaleId: MOCK_PRESALE_ID,
        albumId: ALBUM_ID,
        status: read().purchased ? 'paid' : 'pending',
        supporterNumber: read().purchased ? 1288 : null,
        amountUzs: 15_000,
        fiscalReceiptUrl: null,
      }),
    remind: (_id, on) => {
      write({ reminded: on });
      return delay({ reminded: on });
    },
    myBadges: (): Promise<SupporterBadge[]> =>
      delay(
        read().purchased
          ? [
              {
                presaleId: MOCK_PRESALE_ID,
                albumId: ALBUM_ID,
                albumTitle: 'Yangi tong',
                artistName: 'Shahzoda',
                supporterNumber: 1288,
                purchasedAt: iso(-3_600_000),
              },
            ]
          : [],
      ),
    userBadges: () =>
      delay([
        {
          presaleId: MOCK_PRESALE_ID,
          albumId: ALBUM_ID,
          albumTitle: 'Yangi tong',
          artistName: 'Shahzoda',
          supporterNumber: 12,
          purchasedAt: iso(-86_400_000),
        },
      ]),
  };
}
