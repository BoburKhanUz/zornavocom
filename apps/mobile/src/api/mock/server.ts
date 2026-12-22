import type { UserMe } from '@zornavo/shared';
import { phoneOtpRequestSchema, phoneOtpVerifySchema, emailLoginSchema } from '@zornavo/shared';
import { searchItems } from '@/lib/search';
import type { Transport, TransportRequest, TransportResponse } from '../client';
import type { AlbumDetail, ArtistDetail, Home, Playlist, SearchResult, TrackDetail } from '../types';
import {
  ALBUMS,
  ARTISTS,
  ARTIST_META,
  COLLECTIONS,
  GENRES,
  LYRICS,
  MOCK_CAPTCHA_PHONE,
  MOCK_OTP_CODE,
  TRACKS,
  TRACK_GENRE,
  mockId,
  streamUrlFor,
} from './data';

/**
 * Xotiradagi mock API. Haqiqiy API kontraktini (status kodlar, xato shakli, token rotatsiyasi)
 * imkon qadar aniq takrorlaydi, shunda klient logikasi real backendga o'zgarishsiz o'tadi.
 */
export interface MockServerOptions {
  latencyMs?: number;
  now?: () => number;
  accessTtlSec?: number;
}

interface RefreshRecord {
  userId: string;
  family: string;
  used: boolean;
}

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string, details?: unknown) =>
  json(statusCode, { statusCode, code, message, ...(details === undefined ? {} : { details }) });

let seq = 0;
const token = (kind: string) => `${kind}.${Date.now().toString(36)}.${(++seq).toString(36)}.${Math.random().toString(36).slice(2, 10)}`;

export function createMockServer(opts: MockServerOptions = {}) {
  const now = opts.now ?? Date.now;
  const accessTtl = opts.accessTtlSec ?? 900;
  const users = new Map<string, UserMe>();
  const userByPhone = new Map<string, string>();
  const access = new Map<string, { userId: string; exp: number }>();
  const refresh = new Map<string, RefreshRecord>();
  const likes = new Map<string, Set<string>>();
  const follows = new Map<string, Set<string>>();
  const otpRequests = new Map<string, number>();

  function issue(userId: string, family = token('fam')) {
    const a = token('at');
    const r = token('rt');
    access.set(a, { userId, exp: now() + accessTtl * 1000 });
    refresh.set(r, { userId, family, used: false });
    return { accessToken: a, refreshToken: r, expiresIn: accessTtl };
  }

  function createUser(partial: Partial<UserMe>): UserMe {
    const id = mockId('b1', users.size + 1);
    const user: UserMe = {
      id,
      displayName: '',
      avatarUrl: null,
      phone: null,
      email: null,
      locale: 'uz-Latn',
      roles: ['listener'],
      hideExplicit: false,
      createdAt: new Date(now()).toISOString(),
      ...partial,
    };
    users.set(id, user);
    likes.set(id, new Set([TRACKS[1]!.id, TRACKS[3]!.id, TRACKS[12]!.id]));
    follows.set(id, new Set([ARTISTS[0]!.id]));
    return user;
  }

  function authUser(req: TransportRequest): string | null {
    const h = req.headers.Authorization ?? req.headers.authorization;
    if (!h?.startsWith('Bearer ')) return null;
    const rec = access.get(h.slice(7));
    if (!rec || rec.exp <= now()) return null;
    return rec.userId;
  }

  const withLiked = (userId: string | null) => (t: (typeof TRACKS)[number]) => ({
    ...t,
    liked: userId ? (likes.get(userId)?.has(t.id) ?? false) : false,
  });

  function home(userId: string | null): Home {
    const mark = withLiked(userId);
    return {
      premiere: {
        album: ALBUMS[0]!,
        headline: 'Konsta',
        description: "Haqiqiy hislar, chuqur maʼno va zamonaviy ohanglar uygʻunligi. Yangi albomni birinchilardan boʻlib tinglang.",
      },
      trending: [...TRACKS].sort((a, b) => b.playCount - a.playCount).slice(0, 10).map(mark),
      newReleases: [...ALBUMS].sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '')),
      collections: COLLECTIONS.map(({ trackIds: _t, ...c }) => c),
      popularArtists: ARTISTS,
    };
  }

  async function handle(req: TransportRequest): Promise<TransportResponse> {
    const [pathname, qs = ''] = req.path.split('?');
    const query = new URLSearchParams(qs);
    const parts = (pathname ?? '').split('/').filter(Boolean);
    const route = `${req.method} /${parts.map((p, i) => (i > 0 && /^[0-9a-f-]{36}$|^liked$/.test(p) ? ':id' : p)).join('/')}`;
    const id = parts.find((p, i) => i > 0 && /^[0-9a-f-]{36}$|^liked$/.test(p)) ?? '';
    const userId = authUser(req);
    const body = (req.body ?? {}) as Record<string, unknown>;

    switch (route) {
      case 'POST /auth/phone/request': {
        const parsed = phoneOtpRequestSchema.safeParse(body);
        if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid phone');
        const phone = parsed.data.phone;
        if (phone === MOCK_CAPTCHA_PHONE && !req.headers['X-Captcha-Token']) {
          return error(403, 'CAPTCHA_REQUIRED', 'Captcha required', { provider: 'turnstile' });
        }
        const last = otpRequests.get(phone);
        if (last && now() - last < 60_000) {
          return error(429, 'TOO_MANY_REQUESTS', 'Too many requests', { retryAfterSec: Math.ceil((60_000 - (now() - last)) / 1000) });
        }
        otpRequests.set(phone, now());
        return json(200, { resendAfterSec: 60, ttlSec: 300 });
      }
      case 'POST /auth/phone/verify': {
        const parsed = phoneOtpVerifySchema.safeParse(body);
        if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        if (parsed.data.code !== MOCK_OTP_CODE) return error(400, 'OTP_INVALID', 'Invalid code');
        let uid = userByPhone.get(parsed.data.phone);
        const isNewUser = !uid;
        if (!uid) {
          uid = createUser({ phone: parsed.data.phone, displayName: parsed.data.displayName ?? '' }).id;
          userByPhone.set(parsed.data.phone, uid);
        }
        return json(200, { ...issue(uid), isNewUser });
      }
      case 'POST /auth/email/login': {
        const parsed = emailLoginSchema.safeParse(body);
        if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        if (parsed.data.email.toLowerCase() !== 'demo@zornavo.com' || parsed.data.password !== 'zornavo123') {
          return error(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
        }
        const existing = [...users.values()].find((u) => u.email === 'demo@zornavo.com');
        const user = existing ?? createUser({ email: 'demo@zornavo.com', displayName: 'Demo' });
        return json(200, { ...issue(user.id), isNewUser: false });
      }
      case 'POST /auth/google':
      case 'POST /auth/telegram': {
        const user = createUser({ displayName: route.endsWith('google') ? 'Google foydalanuvchi' : 'Telegram foydalanuvchi' });
        return json(200, { ...issue(user.id), isNewUser: false });
      }
      case 'POST /auth/refresh': {
        const rt = String(body.refreshToken ?? '');
        const rec = refresh.get(rt);
        if (!rec) return error(401, 'REFRESH_TOKEN_INVALID', 'Invalid refresh token');
        if (rec.used) {
          // Qayta ishlatish — o'g'irlangan token belgisi: butun oilani bekor qilamiz.
          for (const [k, v] of refresh) if (v.family === rec.family) refresh.delete(k);
          return error(401, 'REFRESH_TOKEN_REUSED', 'Refresh token reuse detected');
        }
        rec.used = true;
        return json(200, issue(rec.userId, rec.family));
      }
      case 'POST /auth/logout':
        return json(204, null);
      case 'GET /me': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(200, users.get(userId));
      }
      case 'PATCH /me': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const u = users.get(userId)!;
        const next = { ...u };
        if (typeof body.displayName === 'string') next.displayName = body.displayName.trim().slice(0, 80);
        if (typeof body.hideExplicit === 'boolean') next.hideExplicit = body.hideExplicit;
        users.set(userId, next);
        return json(200, next);
      }
      case 'GET /home':
        return json(200, home(userId));
      case 'GET /genres':
        return json(200, GENRES);
      case 'GET /search': {
        const q = query.get('q') ?? '';
        const result: SearchResult = {
          tracks: searchItems(TRACKS, q, (t) => [t.title, ...t.artists.map((a) => a.name), TRACK_GENRE.get(t.id) ?? '']).map(withLiked(userId)),
          artists: searchItems(ARTISTS, q, (a) => [a.name]),
          albums: searchItems(ALBUMS, q, (a) => [a.title, ...a.artists.map((x) => x.name)]),
        };
        return json(200, result);
      }
      case 'GET /tracks/:id': {
        const t = TRACKS.find((x) => x.id === id);
        if (!t) return error(404, 'NOT_FOUND', 'Track not found');
        const detail: TrackDetail = {
          ...withLiked(userId)(t),
          lyrics: LYRICS[t.id] ?? null,
          genre: TRACK_GENRE.get(t.id) ?? null,
          releaseDate: ALBUMS.find((a) => a.id === t.album?.id)?.releaseDate ?? null,
        };
        return json(200, detail);
      }
      case 'GET /tracks/:id/stream': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(200, { url: streamUrlFor(id), expiresAt: new Date(now() + 3600_000).toISOString() });
      }
      case 'GET /artists/:id': {
        const a = ARTISTS.find((x) => x.id === id);
        const meta = ARTIST_META.get(id);
        if (!a || !meta) return error(404, 'NOT_FOUND', 'Artist not found');
        const detail: ArtistDetail = {
          ...a,
          bio: meta.bio,
          followers: meta.followers,
          monthlyListeners: meta.monthly,
          following: userId ? (follows.get(userId)?.has(id) ?? false) : false,
          topTracks: TRACKS.filter((t) => t.artists.some((x) => x.id === id))
            .sort((x, y) => y.playCount - x.playCount)
            .map(withLiked(userId)),
          albums: ALBUMS.filter((al) => al.artists.some((x) => x.id === id)),
        };
        return json(200, detail);
      }
      case 'GET /albums/:id': {
        const al = ALBUMS.find((x) => x.id === id);
        if (!al) return error(404, 'NOT_FOUND', 'Album not found');
        const tracks = TRACKS.filter((t) => t.album?.id === id).map(withLiked(userId));
        const detail: AlbumDetail = {
          ...al,
          tracks,
          totalDurationSec: tracks.reduce((s, t) => s + t.durationSec, 0),
          label: al.artists[0]?.name === 'Konsta' ? 'Zornavo Records' : null,
        };
        return json(200, detail);
      }
      case 'GET /collections/:id': {
        const c = COLLECTIONS.find((x) => x.id === id);
        if (!c) return error(404, 'NOT_FOUND', 'Collection not found');
        const pl: Playlist = {
          id: c.id,
          title: c.title,
          description: c.description,
          coverUrl: c.coverUrl,
          ownerName: 'Zornavo',
          isPublic: true,
          tracks: c.trackIds.map((tid) => TRACKS.find((t) => t.id === tid)!).map(withLiked(userId)),
        };
        return json(200, pl);
      }
      case 'GET /me/likes': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const set = likes.get(userId) ?? new Set();
        return json(200, { items: TRACKS.filter((t) => set.has(t.id)).map(withLiked(userId)), nextCursor: null });
      }
      case 'PUT /me/likes/:id':
      case 'DELETE /me/likes/:id': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        if (!TRACKS.some((t) => t.id === id)) return error(404, 'NOT_FOUND', 'Track not found');
        const set = likes.get(userId) ?? new Set<string>();
        if (req.method === 'PUT') set.add(id);
        else set.delete(id);
        likes.set(userId, set);
        return json(204, null);
      }
      case 'PUT /me/follows/:id':
      case 'DELETE /me/follows/:id': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const set = follows.get(userId) ?? new Set<string>();
        if (req.method === 'PUT') set.add(id);
        else set.delete(id);
        follows.set(userId, set);
        return json(204, null);
      }
      default:
        return error(404, 'NOT_FOUND', `No mock route for ${route}`);
    }
  }

  const transport: Transport = async (req) => {
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    return handle(req);
  };

  return {
    transport,
    /** Testlar uchun: access tokenni muddatidan oldin bekor qiladi. */
    expireAccessTokens() {
      for (const v of access.values()) v.exp = 0;
    },
  };
}
