import {
  DEFAULT_PUBLIC_SETTINGS,
  LISTENER_FLAG_KEYS,
  type ClientQueuedPlay,
  type TrackSummary,
} from '@zornavo/shared';
import type { TransportResponse } from '../client';
import { ALBUMS, ARTISTS, COLLECTIONS, GENRES, TRACKS, TRACK_GENRE } from './data';
import { mockPersonaEntitlement } from './persona';

/**
 * Mock API: tinglash hodisalari, server tarixi, chartlar, janr/kayfiyat sahifalari, bayroqlar, ochiq sozlamalar,
 * ilova versiyasi va skip limiti. Skrinshotlar uchun boshqaruv (faqat mock rejimda, EXPO_PUBLIC_MOCK_*):
 *  - `EXPO_PUBLIC_MOCK_APP_UPDATE=soft|force` — ilova versiyasi javobi;
 *  - `EXPO_PUBLIC_MOCK_SKIP_LIMIT=<n>` — bepul tarif skip limiti (standart 6, 0 — cheksiz);
 *  - `EXPO_PUBLIC_MOCK_FLAGS_OFF=listener.charts,...` — o'chirilgan bayroqlar;
 *  - `EXPO_PUBLIC_MOCK_MAINTENANCE=1` — texnik ishlar banneri;
 *  - `EXPO_PUBLIC_MOCK_GUEST_ACCESS=closed` — "faqat akkaunt bilan" (`guest_access_mobile = false`);
 *  - `EXPO_PUBLIC_MOCK_PRESALE=off` — "Erta tinglash" o'chiq (`presale_enabled = false`);
 *  - `EXPO_PUBLIC_MOCK_PERSONA=free|premium|trial` — tinglovchi tarifi (`persona.ts`; web'da `?persona=`).
 */
export interface MockListenerKnobs {
  appUpdate?: 'soft' | 'force' | '';
  skipLimit?: number;
  flagsOff?: string[];
  maintenance?: boolean;
  /** `guest_access_mobile = false` — mehmon faqat kirish ekranini ko'radi. */
  guestClosed?: boolean;
  /** `presale_enabled = false` — "Erta tinglash" kirish nuqtalari yashiriladi. */
  presaleOff?: boolean;
}

export function knobsFromEnv(): MockListenerKnobs {
  const limit = Number(process.env.EXPO_PUBLIC_MOCK_SKIP_LIMIT ?? '6');
  const upd = process.env.EXPO_PUBLIC_MOCK_APP_UPDATE;
  return {
    appUpdate: upd === 'soft' || upd === 'force' ? upd : '',
    skipLimit: Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : 6,
    flagsOff: (process.env.EXPO_PUBLIC_MOCK_FLAGS_OFF ?? '')
      .split(',')
      .map((s: string) => s.trim())
      .filter(Boolean),
    maintenance: process.env.EXPO_PUBLIC_MOCK_MAINTENANCE === '1',
    guestClosed: process.env.EXPO_PUBLIC_MOCK_GUEST_ACCESS === 'closed',
    presaleOff: process.env.EXPO_PUBLIC_MOCK_PRESALE === 'off',
  };
}

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string, details?: unknown) =>
  json(statusCode, { statusCode, code, message, ...(details === undefined ? {} : { details }) });

/** Mock janr → treklardagi janr nomlari (data.ts `genre`). */
const GENRE_TRACKS: Record<string, string[]> = {
  'milliy-pop': ['Pop'],
  maqom: ['Maqom'],
  'hip-hop': ['Hip-Hop'],
  raqsbop: ['Pop', 'Hip-Hop'],
  retro: ['Retro'],
  toy: ['Pop', 'Estrada'],
  sokin: ['Maqom', 'Retro'],
  estrada: ['Estrada'],
};

const HOUR = 3600_000;
/** API: tarixda 5 soniyadan qisqa tinglashlar ko'rinmaydi. */
const HISTORY_MIN_MS = 5000;

export function createListenerMockRoutes(deps: {
  now: () => number;
  follows: Map<string, Set<string>>;
  withLiked: (userId: string | null) => (t: TrackSummary) => TrackSummary;
  knobs?: MockListenerKnobs;
}) {
  const knobs = { ...knobsFromEnv(), ...deps.knobs };
  const plays = new Map<string, Map<string, ClientQueuedPlay>>();
  const clearedAt = new Map<string, number>();
  const skips = new Map<string, number[]>();

  const skipLimit = () => knobs.skipLimit ?? 0;
  const usedSkips = (userId: string) =>
    (skips.get(userId) ?? []).filter((t) => deps.now() - t < HOUR);

  /** `GET /tracks/:id/stream?skip=1` — limit oshsa 429 (server bilan bir xil shakl). */
  function consumeSkip(userId: string | null, query: URLSearchParams): TransportResponse | null {
    if (!userId || (query.get('skip') !== '1' && query.get('skip') !== 'true')) return null;
    if (mockPersonaEntitlement(deps.now()).premium) return null;
    const limit = skipLimit();
    if (limit <= 0) return null;
    const used = usedSkips(userId);
    if (used.length >= limit) {
      const retryAfterSec = Math.max(1, Math.ceil((used[0]! + HOUR - deps.now()) / 1000));
      return error(429, 'SKIP_LIMIT_REACHED', 'Soatlik skip limiti tugadi', {
        retryAfterSec,
        limit,
      });
    }
    skips.set(userId, [...used, deps.now()]);
    return null;
  }

  function handle(
    method: string,
    parts: string[],
    query: URLSearchParams,
    userId: string | null,
    body: Record<string, unknown>,
  ): TransportResponse | null {
    const path = `/${parts.join('/')}`;
    const mark = deps.withLiked(userId);
    const needAuth = () => error(401, 'TOKEN_EXPIRED', 'Unauthorized');

    if (method === 'GET' && parts[0] === 'charts' && parts.length === 2) {
      const period = parts[1]!;
      if (!['daily', 'weekly', 'monthly'].includes(period))
        return error(400, 'VALIDATION_ERROR', 'Bad period');
      const offset = period === 'daily' ? 0 : period === 'weekly' ? 3 : 7;
      const sorted = [...TRACKS].sort((a, b) => b.playCount - a.playCount);
      const rotated = [
        ...sorted.slice(offset % sorted.length),
        ...sorted.slice(0, offset % sorted.length),
      ];
      return json(200, {
        period,
        updatedAt: new Date(deps.now() - 2 * HOUR).toISOString(),
        items: rotated.map((t, i) => ({
          rank: i + 1,
          previousRank: i % 4 === 0 ? null : i % 3 === 0 ? i + 3 : Math.max(1, i - 1),
          track: mark(t),
        })),
      });
    }

    if (method === 'GET' && parts[0] === 'genres' && parts.length === 2) {
      const g = GENRES.find((x) => x.id === parts[1] || x.slug === parts[1]);
      if (!g) return error(404, 'NOT_FOUND', 'Genre not found');
      const names = GENRE_TRACKS[g.id] ?? [g.name];
      const tracks = TRACKS.filter((t) => names.includes(TRACK_GENRE.get(t.id) ?? ''));
      const artistIds = new Set(tracks.flatMap((t) => t.artists.map((a) => a.id)));
      const albumIds = new Set(tracks.map((t) => t.album?.id).filter(Boolean));
      return json(200, {
        ...g,
        topTracks: tracks.sort((a, b) => b.playCount - a.playCount).map(mark),
        albums: ALBUMS.filter((a) => albumIds.has(a.id)),
        artists: ARTISTS.filter((a) => artistIds.has(a.id)),
        playlists: COLLECTIONS.filter((c) =>
          c.trackIds.some((id) => tracks.some((t) => t.id === id)),
        ).map(({ trackIds: _t, ...c }) => c),
      });
    }

    // Kayfiyatlar (`/moods`) — `social.ts` mock'ida (bitta manba).

    if (method === 'GET' && path === '/me/following/artists') {
      if (!userId) return needAuth();
      const set = deps.follows.get(userId) ?? new Set();
      return json(200, { items: ARTISTS.filter((a) => set.has(a.id)), nextCursor: null });
    }

    if (method === 'POST' && path === '/plays') {
      if (!userId) return needAuth();
      const events = (Array.isArray(body.events) ? body.events : [body]) as ClientQueuedPlay[];
      if (events.length === 0 || events.length > 200)
        return error(400, 'VALIDATION_ERROR', 'events: 1..200');
      const mine = plays.get(userId) ?? new Map<string, ClientQueuedPlay>();
      let accepted = 0;
      let duplicates = 0;
      let counted = 0;
      const rejected: { index: number; clientEventId: string | null; code: string }[] = [];
      events.forEach((e, index) => {
        if (!TRACKS.some((t) => t.id === e.trackId)) {
          rejected.push({ index, clientEventId: e.clientEventId ?? null, code: 'TRACK_NOT_FOUND' });
          return;
        }
        if (mine.has(e.clientEventId)) {
          duplicates++;
          return;
        }
        mine.set(e.clientEventId, e);
        accepted++;
        if (e.durationListenedMs >= DEFAULT_PUBLIC_SETTINGS.min_play_seconds * 1000) counted++;
      });
      plays.set(userId, mine);
      return json(200, { accepted, duplicates, counted, rejected });
    }

    if (path === '/me/history') {
      if (!userId) return needAuth();
      if (method === 'DELETE') {
        clearedAt.set(userId, deps.now());
        return json(200, { clearedAt: new Date(deps.now()).toISOString() });
      }
      if (method === 'GET') {
        const floor = clearedAt.get(userId) ?? 0;
        const items = [...(plays.get(userId)?.values() ?? [])]
          .filter((p) => p.durationListenedMs >= HISTORY_MIN_MS && Date.parse(p.occurredAt) > floor)
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
          .flatMap((p) => {
            const t = TRACKS.find((x) => x.id === p.trackId);
            return t ? [{ playedAt: p.occurredAt, track: mark(t) }] : [];
          });
        return json(200, { items: items.slice(0, 50), nextCursor: null });
      }
    }

    if (method === 'GET' && path === '/player/entitlements') {
      if (!userId) return needAuth();
      const persona = mockPersonaEntitlement(deps.now());
      const limit = persona.premium ? 0 : skipLimit();
      return json(200, {
        ...persona,
        allFreeMode: false,
        maxQuality: persona.premium ? 'high' : 'normal',
        skipLimitPerHour: limit > 0 ? limit : null,
        skipsRemaining: limit > 0 ? Math.max(0, limit - usedSkips(userId).length) : null,
        adsEnabled: false,
        offline: { allowed: true, maxDevices: 3, licenseDays: 30 },
        hideExplicit: false,
        oqimCanPlay: true,
        oqimCanTune: true,
      });
    }

    if (method === 'GET' && path === '/flags') {
      const off = new Set(knobs.flagsOff ?? []);
      return json(200, {
        flags: Object.fromEntries(LISTENER_FLAG_KEYS.map((k) => [k, !off.has(k)])),
      });
    }

    if (method === 'GET' && path === '/settings/public') {
      return json(200, {
        ...DEFAULT_PUBLIC_SETTINGS,
        free_skip_limit_per_hour: skipLimit(),
        ads_enabled: true,
        welcome_trial_days: 30,
        maintenance_mode: knobs.maintenance
          ? {
              enabled: true,
              message: {
                'uz-Latn': 'Bugun 02:00–03:00 da texnik ishlar olib boriladi.',
                'uz-Cyrl': 'Бугун 02:00–03:00 да техник ишлар олиб борилади.',
                ru: 'Сегодня с 02:00 до 03:00 проводятся технические работы.',
                en: 'Scheduled maintenance today 02:00–03:00.',
              },
            }
          : { enabled: false },
        guest_access_mobile: !knobs.guestClosed,
        presale_enabled: !knobs.presaleOff,
      });
    }

    if (method === 'GET' && path === '/app-version') {
      const platform = query.get('platform') === 'android' ? 'android' : 'ios';
      const version = query.get('version') ?? '0.0.0';
      const mode = knobs.appUpdate;
      return json(200, {
        platform,
        minSupported: mode === 'force' ? '99.0.0' : '0.0.0',
        latest: mode ? '99.1.0' : version,
        forceUpdate: false,
        updateRequired: mode === 'force',
        updateAvailable: Boolean(mode),
        storeUrl: null,
      });
    }

    return null;
  }

  return { handle, consumeSkip };
}
