import {
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
  emailLoginSchema,
  notificationDefaultEnabled,
  NOTIFICATION_TYPES,
  USER_NOTIFICATION_CHANNELS,
  type ClientNotification,
  type UserMe,
} from '@zornavo/shared';
import { applyMockState } from './qaState';
import { searchItems } from '@/lib/search';
import type { Transport, TransportRequest, TransportResponse } from '../client';
import type {
  AlbumDetail,
  ArtistDetail,
  Home,
  Playlist,
  SearchResult,
  TrackDetail,
} from '../types';
import { createAccountRoutes } from './accountRoutes';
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
import { createMockIdentityRoutes } from './identities';
import { createOqimMock, mockOqimCapabilities } from '@/oqim/mock';
import { DEMO_USERS, createSocialMock } from './social';
import { createUsernameRoutes } from './usernameRoutes';
import { createListenerMockRoutes, knobsFromEnv, type MockListenerKnobs } from './listenerRoutes';
import {
  MOCK_RINGTONES,
  MOCK_RINGTONE_LIMIT,
  MOCK_RINGTONE_PERIOD_DAYS,
  MOCK_VIDEOS,
  mockVideoAd,
  mockVideoDetail,
} from './media';
import { demoAudioUrl } from './audio';
import { mockPersonaEntitlement } from './persona';

/**
 * Xotiradagi mock API. Haqiqiy API kontraktini (status kodlar, xato shakli, token rotatsiyasi)
 * imkon qadar aniq takrorlaydi, shunda klient logikasi real backendga o'zgarishsiz o'tadi.
 */
/** Mock sessiyani saqlash joyi (web'da sessionStorage): sahifa yangilanganda mock login yo'qolmasin. */
export interface MockSessionPersistence {
  load(): string | null;
  save(value: string): void;
}

export interface MockServerOptions {
  /** Berilsa — foydalanuvchilar va mock tokenlar shu yerga yoziladi va ishga tushishda tiklanadi. */
  persistence?: MockSessionPersistence;
  latencyMs?: number;
  now?: () => number;
  accessTtlSec?: number;
  /** Tinglovchi qo'shimcha marshrutlari sozlamalari (testlar uchun; standart — EXPO_PUBLIC_MOCK_*). */
  listener?: MockListenerKnobs;
}

interface RefreshRecord {
  userId: string;
  family: string;
  used: boolean;
}

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string, details?: unknown) =>
  json(statusCode, { statusCode, code, message, ...(details === undefined ? {} : { details }) });

type MockNotification = ClientNotification & { read: boolean };

/** Demo inbox: turli turlar (matn klientda i18n orqali). */
function seedInbox(nowMs: number, albumId: string, trackId: string): MockNotification[] {
  const ago = (h: number) => new Date(nowMs - h * 3600_000).toISOString();
  const n = (
    i: number,
    type: ClientNotification['type'],
    titleKey: string,
    params: Record<string, unknown> | null,
    data: Record<string, unknown> | null,
    h: number,
    read = false,
  ): MockNotification => ({
    id: `00000000-0000-4000-8000-0000000f${String(i).padStart(4, '0')}`,
    type,
    titleKey,
    params,
    data,
    imageUrl: null,
    read,
    readAt: read ? ago(h) : null,
    createdAt: ago(h),
  });
  return [
    n(
      1,
      'new_release',
      'notifications.new_release',
      { artist: 'Konsta', title: 'Odamlar nima deydi?' },
      { route: `/album/${albumId}`, targetType: 'album', targetId: albumId },
      0.3,
    ),
    n(
      2,
      'comment_reply',
      'notifications.comment_reply',
      { actorName: 'Dilnoza', trackTitle: 'Toshkent oqshomi' },
      { trackId },
      2,
    ),
    n(
      3,
      'system',
      'notifications.legal_update',
      { document: 'Foydalanish shartlari', date: '2027-01-25' },
      { route: '/terms', code: 'terms_of_use' },
      20,
    ),
    n(
      4,
      'subscription',
      'notifications.billing.renewed',
      { until: '2027-01-22T00:00:00Z' },
      { link: '/account/subscription' },
      30,
      true,
    ),
    n(
      5,
      'system',
      'notifications.security.password_changed',
      {},
      { kind: 'security', event: 'password_changed' },
      50,
      true,
    ),
    n(
      6,
      'payment',
      'notifications.billing.payment_failed',
      {},
      { link: '/account/subscription' },
      72,
      true,
    ),
  ];
}

let seq = 0;
const token = (kind: string) =>
  `${kind}.${Date.now().toString(36)}.${(++seq).toString(36)}.${Math.random().toString(36).slice(2, 10)}`;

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

  const ringtoneDownloads = new Map<string, Set<string>>();
  const ringtoneQuota = (uid: string) => {
    const premium = Boolean(users.get(uid)?.premium);
    const used = ringtoneDownloads.get(uid)?.size ?? 0;
    return premium
      ? {
          unlimited: true,
          limit: null,
          used,
          remaining: null,
          periodDays: MOCK_RINGTONE_PERIOD_DAYS,
        }
      : {
          unlimited: false,
          limit: MOCK_RINGTONE_LIMIT,
          used,
          remaining: Math.max(0, MOCK_RINGTONE_LIMIT - used),
          periodDays: MOCK_RINGTONE_PERIOD_DAYS,
        };
  };
  const playlists = new Map<
    string,
    { id: string; userId: string; title: string; trackIds: string[] }
  >();
  const pushTokens = new Map<string, string>();
  /** userId → (licenseId → trackId) */
  const downloads = new Map<string, Map<string, string>>();
  const pendingEmails = new Set<string>();
  /** userId → inbox (yangisi birinchi). */
  const inbox = new Map<string, MockNotification[]>();
  const prefs = new Map<string, Map<string, boolean>>();
  const telegramLinked = new Set<string>();
  const telegramStatus = (linked: boolean) => ({
    available: true,
    linked,
    username: linked ? 'zornavo_demo' : null,
    blocked: false,
  });
  // Saqlangan mock sessiya (faqat foydalanuvchilar va tokenlar; boshqa holat — namuna ma'lumot, qayta tiklanadi).
  const restore = () => {
    try {
      const raw = opts.persistence?.load();
      if (!raw) return;
      const snap = JSON.parse(raw) as {
        users?: [string, UserMe][];
        phones?: [string, string][];
        access?: [string, { userId: string; exp: number }][];
        refresh?: [string, RefreshRecord][];
      };
      for (const [k, v] of snap.users ?? []) {
        users.set(k, v);
        likes.set(k, new Set([TRACKS[1]!.id, TRACKS[3]!.id, TRACKS[12]!.id]));
        follows.set(k, new Set([ARTISTS[0]!.id]));
      }
      for (const [k, v] of snap.phones ?? []) userByPhone.set(k, v);
      for (const [k, v] of snap.access ?? []) access.set(k, v);
      for (const [k, v] of snap.refresh ?? []) refresh.set(k, v);
    } catch {
      // Buzilgan yozuv — toza mock holat.
    }
  };
  const persist = () => {
    if (!opts.persistence) return;
    try {
      opts.persistence.save(
        JSON.stringify({
          users: [...users],
          phones: [...userByPhone],
          access: [...access],
          refresh: [...refresh],
        }),
      );
    } catch {
      // Saqlash joyi to'la/yopiq — sessiya faqat xotirada qoladi.
    }
  };
  restore();
  const identityRoutes = createMockIdentityRoutes({ now, user: (id) => users.get(id) });
  const inboxOf = (userId: string) => {
    let list = inbox.get(userId);
    if (!list) {
      list = seedInbox(now(), ALBUMS[0]?.id ?? mockId('b1', 1), TRACKS[0]?.id ?? mockId('c1', 1));
      inbox.set(userId, list);
    }
    return list;
  };
  const prefItems = (userId: string) => {
    const m = prefs.get(userId) ?? new Map<string, boolean>();
    return NOTIFICATION_TYPES.filter((x) => x !== 'system').flatMap((type) =>
      USER_NOTIFICATION_CHANNELS.map((channel) => ({
        type,
        channel,
        enabled: m.get(`${type}:${channel}`) ?? notificationDefaultEnabled(type, channel),
      })),
    );
  };

  function issue(userId: string, family = token('fam')) {
    const a = token('at');
    const r = token('rt');
    access.set(a, { userId, exp: now() + accessTtl * 1000 });
    refresh.set(r, { userId, family, used: false });
    return { accessToken: a, refreshToken: r, expiresIn: accessTtl };
  }

  /** API `AuthResult` (bearer transport). */
  function authResult(userId: string, isNewUser?: boolean, family?: string) {
    return {
      user: users.get(userId)!,
      tokens: issue(userId, family),
      transport: 'bearer' as const,
      mfaRequired: false,
      ...(isNewUser === undefined ? {} : { isNewUser }),
    };
  }

  const playlistSummary = (p: {
    id: string;
    userId: string;
    title: string;
    trackIds: string[];
  }) => ({
    id: p.id,
    title: p.title,
    coverUrl: TRACKS.find((t) => t.id === p.trackIds[0])?.coverUrl ?? null,
    owner: { id: p.userId, displayName: users.get(p.userId)?.displayName ?? '' },
    trackCount: p.trackIds.length,
    editorial: false,
    ...accountRoutes.summaryExtra(p.id),
  });
  const accountRoutes = createAccountRoutes({
    users,
    playlists,
    now,
    summary: (p) => playlistSummary(p),
  });
  const license = (id: string, trackId: string, withUrl: boolean) => ({
    id,
    trackId,
    status: 'active' as const,
    quality: 'normal' as const,
    licenseExpiresAt: new Date(now() + 30 * 24 * 3600_000).toISOString(),
    keyVersion: 1,
    keyIds: [],
    url: withUrl ? streamUrlFor(trackId) : null,
    urlExpiresAt: withUrl ? new Date(now() + 300_000).toISOString() : null,
  });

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
        tagline: 'Konsta',
        description:
          'Haqiqiy hislar, chuqur maʼno va zamonaviy ohanglar uygʻunligi. Yangi albomni birinchilardan boʻlib tinglang.',
      },
      trending: [...TRACKS]
        .sort((a, b) => b.playCount - a.playCount)
        .slice(0, 10)
        .map(mark),
      newReleases: [...ALBUMS].sort((a, b) =>
        (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''),
      ),
      collections: COLLECTIONS.map(({ trackIds: _t, ...c }) => c),
      popularArtists: ARTISTS,
      genres: GENRES,
      // Mock suratlari (vizual baseline) o'zgarmasin: bannerlar komponent testlarida tekshiriladi.
      banners: [],
      blocks: null,
      sections: [],
    };
  }

  const socialMock = createSocialMock();
  const oqimMock = createOqimMock();
  const socialCtx = (
    method: string,
    route: string,
    parts: string[],
    id: string,
    body: Record<string, unknown>,
    userId: string | null,
  ) => ({
    method,
    route,
    parts,
    id,
    body,
    userId,
    now,
    user: (uid: string) => users.get(uid),
    liked: (uid: string) => likes.get(uid) ?? new Set<string>(),
    followedArtists: (uid: string) => follows.get(uid) ?? new Set<string>(),
    personalRecs: (uid: string) =>
      users.get(uid)?.preferences?.personalizedRecommendations !== false,
    withLiked,
  });
  const usernameRoutes = createUsernameRoutes({
    users,
    now,
    demo: DEMO_USERS,
    profile: (id, viewer) =>
      socialMock.handle(socialCtx('GET', 'GET /users/:id', ['users', id], id, {}, viewer)),
  });
  const listener = createListenerMockRoutes({ now, follows, withLiked, knobs: opts.listener });

  async function handle(req: TransportRequest): Promise<TransportResponse> {
    const [pathname, qs = ''] = req.path.split('?');
    const query = new URLSearchParams(qs);
    const parts = (pathname ?? '').split('/').filter(Boolean);
    const route = `${req.method} /${parts.map((p, i) => (i > 0 && /^[0-9a-f-]{36}$|^liked$/.test(p) ? ':id' : p)).join('/')}`;
    const id = parts.find((p, i) => i > 0 && /^[0-9a-f-]{36}$|^liked$/.test(p)) ?? '';
    const userId = authUser(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const identityResponse = identityRoutes(route, id, userId, body);
    if (identityResponse) return identityResponse;

    switch (route) {
      case 'POST /auth/phone/request': {
        const parsed = phoneOtpRequestSchema.safeParse(body);
        if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid phone');
        const phone = parsed.data.phone;
        if (phone === MOCK_CAPTCHA_PHONE && !parsed.data.captchaToken) {
          return error(403, 'CAPTCHA_REQUIRED', 'Captcha required', { provider: 'turnstile' });
        }
        const last = otpRequests.get(phone);
        if (last && now() - last < 60_000) {
          return error(429, 'TOO_MANY_REQUESTS', 'Too many requests', {
            retryAfterSec: Math.ceil((60_000 - (now() - last)) / 1000),
          });
        }
        otpRequests.set(phone, now());
        return json(200, { sent: true, retryAfterSec: 60, expiresInSec: 300 });
      }
      case 'POST /auth/phone/verify': {
        const parsed = phoneOtpVerifySchema.safeParse(body);
        if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        if (parsed.data.code !== MOCK_OTP_CODE) return error(400, 'OTP_INVALID', 'Invalid code');
        let uid = userByPhone.get(parsed.data.phone);
        const isNewUser = !uid;
        if (!uid) {
          uid = createUser({
            phone: parsed.data.phone,
            displayName: parsed.data.displayName ?? '',
          }).id;
          userByPhone.set(parsed.data.phone, uid);
        }
        return json(200, authResult(uid, isNewUser));
      }
      case 'POST /auth/email/login': {
        const parsed = emailLoginSchema.safeParse(body);
        if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        if (pendingEmails.has(parsed.data.email.toLowerCase()))
          return error(403, 'EMAIL_NOT_VERIFIED', 'Email not verified');
        if (
          parsed.data.email.toLowerCase() !== 'demo@zornavo.com' ||
          parsed.data.password !== 'zornavo123'
        ) {
          return error(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
        }
        const existing = [...users.values()].find((u) => u.email === 'demo@zornavo.com');
        const user = existing ?? createUser({ email: 'demo@zornavo.com', displayName: 'Demo' });
        return json(200, authResult(user.id, false));
      }
      case 'POST /auth/email/register': {
        const email = String(body.email ?? '').toLowerCase();
        if (!email.includes('@') || String(body.password ?? '').length < 8)
          return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        pendingEmails.add(email);
        return json(202, { status: 'accepted' });
      }
      case 'POST /auth/email/verify/resend':
      case 'POST /auth/password/forgot':
        return json(202, { status: 'accepted' });
      case 'POST /auth/google':
      case 'POST /auth/apple':
      case 'POST /auth/telegram': {
        const name = route.endsWith('google')
          ? 'Google foydalanuvchi'
          : route.endsWith('apple')
            ? 'Apple foydalanuvchi'
            : 'Telegram foydalanuvchi';
        const user = createUser({ displayName: name });
        return json(200, authResult(user.id, false));
      }
      case 'POST /auth/telegram/bot/start':
        return json(200, {
          requestId: 'mock-telegram-request-0001',
          url: 'https://t.me/zornavo_demo_bot?start=demo',
          expiresInSec: 600,
        });
      case 'POST /auth/telegram/bot/verify': {
        if (body.code !== MOCK_OTP_CODE) return error(400, 'OTP_INVALID', 'Invalid code');
        const user = createUser({ displayName: 'Telegram foydalanuvchi' });
        telegramLinked.add(user.id);
        return json(200, authResult(user.id, false));
      }
      case 'GET /me/telegram':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(200, telegramStatus(telegramLinked.has(userId)));
      case 'POST /me/telegram/link':
        // Demo: havola olinishi bilan ulangan hisoblanadi (haqiqiy rejimda — botda Start bosilganda).
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        telegramLinked.add(userId);
        return json(200, { url: 'https://t.me/zornavo_demo_bot?start=demo', expiresInSec: 600 });
      case 'DELETE /me/telegram':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        telegramLinked.delete(userId);
        return json(200, telegramStatus(false));
      case 'GET /auth/sessions': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const at = new Date(now()).toISOString();
        return json(200, [
          {
            id: mockId('c9', 1),
            deviceName: 'Shu qurilma',
            platform: 'ios',
            ip: '127.0.0.1',
            city: 'Toshkent',
            countryCode: 'UZ',
            userAgent: null,
            createdAt: at,
            lastUsedAt: at,
            current: true,
          },
          {
            id: mockId('c9', 2),
            deviceName: null,
            platform: 'web',
            ip: '10.0.0.2',
            city: 'Samarqand',
            countryCode: 'UZ',
            userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
            createdAt: at,
            lastUsedAt: new Date(now() - 3 * 3600_000).toISOString(),
            current: false,
          },
        ]);
      }
      case 'DELETE /auth/sessions/:id':
        return userId ? json(204, null) : error(401, 'TOKEN_EXPIRED', 'Unauthorized');
      case 'DELETE /auth/sessions':
        return userId ? json(200, { revoked: 1 }) : error(401, 'TOKEN_EXPIRED', 'Unauthorized');
      case 'POST /auth/logout/all': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        for (const [k, v] of access) if (v.userId === userId) access.delete(k);
        for (const [k, v] of refresh) if (v.userId === userId) refresh.delete(k);
        return json(200, { revoked: 2 });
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
        return json(200, authResult(rec.userId, undefined, rec.family));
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
        if (typeof body.displayName === 'string')
          next.displayName = body.displayName.trim().slice(0, 80);
        if (typeof body.hideExplicit === 'boolean') next.hideExplicit = body.hideExplicit;
        if (typeof body.audioQuality === 'string' && next.preferences)
          next.preferences = {
            ...next.preferences,
            audioQuality: body.audioQuality as typeof next.preferences.audioQuality,
          };
        if (typeof body.showSupporterBadges === 'boolean')
          next.preferences = {
            audioQuality: 'auto',
            privateSession: false,
            privateSessionExpiresAt: null,
            personalizedRecommendations: true,
            ...next.preferences,
            showSupporterBadges: body.showSupporterBadges,
          };
        if (typeof body.personalizedRecommendations === 'boolean')
          next.preferences = {
            audioQuality: 'auto',
            privateSession: false,
            privateSessionExpiresAt: null,
            showSupporterBadges: true,
            ...next.preferences,
            personalizedRecommendations: body.personalizedRecommendations,
          };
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
          tracks: searchItems(TRACKS, q, (t) => [
            t.title,
            ...t.artists.map((a) => a.name),
            TRACK_GENRE.get(t.id) ?? '',
          ]).map(withLiked(userId)),
          artists: searchItems(ARTISTS, q, (a) => [a.name]),
          albums: searchItems(ALBUMS, q, (a) => [a.title, ...a.artists.map((x) => x.name)]),
          playlists: [],
          videos: searchItems(MOCK_VIDEOS, q, (v) => [v.title, ...v.artists.map((a) => a.name)]),
        };
        return json(200, result);
      }
      case 'GET /tracks/:id': {
        const t = TRACKS.find((x) => x.id === id);
        if (!t) return error(404, 'NOT_FOUND', 'Track not found');
        const detail: TrackDetail = {
          ...withLiked(userId)(t),
          lyrics: LYRICS[t.id] ?? null,
          genre: GENRES.find((g) => g.name === TRACK_GENRE.get(t.id)) ?? null,
          releaseDate: ALBUMS.find((a) => a.id === t.album?.id)?.releaseDate ?? null,
          likeCount: t.playCount > 0 ? Math.round(t.playCount / 20) : 0,
          credits: t.artists.map((a) => ({ role: 'performer' as const, name: a.name })),
          moreByArtist: TRACKS.filter(
            (x) => x.id !== t.id && x.artists.some((a) => t.artists.some((b) => b.id === a.id)),
          )
            .slice(0, 5)
            .map(withLiked(userId)),
        };
        return json(200, detail);
      }
      case 'GET /tracks/:id/stream': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const skipDenied = listener.consumeSkip(userId, query);
        if (skipDenied) return skipDenied;
        // gainDb — demo: treklar har xil balandlikda (normallashtirishni sinash uchun)
        const gainDb = [-3.5, 1.2, -6, 0][TRACKS.findIndex((t) => t.id === id) % 4] ?? null;
        return json(200, {
          url: streamUrlFor(id),
          type: 'progressive',
          quality: 'normal',
          expiresAt: new Date(now() + 3600_000).toISOString(),
          gainDb,
        });
      }
      case 'GET /player/entitlements': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const persona = mockPersonaEntitlement(now());
        const skipLimit = (opts.listener?.skipLimit ?? knobsFromEnv().skipLimit) || 0;
        return json(200, {
          ...persona,
          allFreeMode: false,
          maxQuality: persona.premium ? 'high' : 'normal',
          // EXPO_PUBLIC_MOCK_SKIP_LIMIT bilan bir xil (stream `?skip=1` shu limitni tekshiradi)
          skipLimitPerHour: persona.premium || !skipLimit ? null : skipLimit,
          skipsRemaining: persona.premium || !skipLimit ? null : skipLimit,
          adsEnabled: !persona.premium,
          offline: { allowed: true, maxDevices: 3, licenseDays: 30 },
          hideExplicit: users.get(userId)?.hideExplicit ?? false,
          ...mockOqimCapabilities(Boolean(users.get(userId)?.premium)),
        });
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
          related: ARTISTS.filter((x) => x.id !== id).slice(0, 4),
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
          label: al.artists[0]?.name === 'Konsta' ? 'ZoʻrNavo Records' : null,
          genre: null,
          moreByArtist: ALBUMS.filter(
            (x) => x.id !== al.id && x.artists.some((a) => al.artists.some((b) => b.id === a.id)),
          ),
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
          owner: c.owner,
          isPublic: true,
          editorial: true,
          trackCount: c.trackCount,
          tracks: c.trackIds.map((tid) => TRACKS.find((t) => t.id === tid)!).map(withLiked(userId)),
          totalDurationSec: c.trackIds.reduce(
            (sum, tid) => sum + (TRACKS.find((t) => t.id === tid)?.durationSec ?? 0),
            0,
          ),
        };
        return json(200, pl);
      }
      case 'GET /me/likes/tracks': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const set = likes.get(userId) ?? new Set();
        // API kabi sahifalangan javob.
        return json(200, {
          items: TRACKS.filter((t) => set.has(t.id)).map(withLiked(userId)),
          nextCursor: null,
        });
      }
      case 'PUT /me/likes/tracks/:id':
      case 'DELETE /me/likes/tracks/:id': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        if (!TRACKS.some((t) => t.id === id)) return error(404, 'NOT_FOUND', 'Track not found');
        const set = likes.get(userId) ?? new Set<string>();
        if (req.method === 'PUT') set.add(id);
        else set.delete(id);
        likes.set(userId, set);
        return json(204, null);
      }
      case 'PUT /me/following/artists/:id':
      case 'DELETE /me/following/artists/:id': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const set = follows.get(userId) ?? new Set<string>();
        if (req.method === 'PUT') set.add(id);
        else set.delete(id);
        follows.set(userId, set);
        return json(204, null);
      }
      case 'GET /me/playlists':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(
          200,
          [...playlists.values()].filter((p) => p.userId === userId).map(playlistSummary),
        );
      case 'POST /me/playlists': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const title = String(body.title ?? '').trim();
        if (!title) return error(400, 'VALIDATION_ERROR', 'Title required');
        const p = {
          id: mockId('c1', playlists.size + 1),
          userId,
          title: title.slice(0, 100),
          trackIds: [] as string[],
        };
        playlists.set(p.id, p);
        return json(201, playlistSummary(p));
      }
      case 'GET /playlists/:id':
      case 'DELETE /playlists/:id':
      case 'POST /playlists/:id/tracks':
      case 'PUT /playlists/:id/tracks':
      case 'DELETE /playlists/:id/tracks/:id': {
        const p = playlists.get(id);
        if (!p || p.userId !== userId) return error(404, 'NOT_FOUND', 'Playlist not found');
        const ids = Array.isArray(body.trackIds) ? (body.trackIds as string[]) : [];
        if (route === 'GET /playlists/:id') {
          const tracks = p.trackIds
            .map((tid) => TRACKS.find((t) => t.id === tid)!)
            .filter(Boolean)
            .map(withLiked(userId));
          return json(200, {
            ...playlistSummary(p),
            tracks,
            totalDurationSec: tracks.reduce((sum, t) => sum + t.durationSec, 0),
          });
        }
        if (route === 'DELETE /playlists/:id') playlists.delete(id);
        else if (route === 'POST /playlists/:id/tracks')
          p.trackIds.push(...ids.filter((t) => !p.trackIds.includes(t)));
        else if (route === 'PUT /playlists/:id/tracks')
          p.trackIds = ids.filter((t) => p.trackIds.includes(t));
        else p.trackIds = p.trackIds.filter((t) => t !== parts[parts.length - 1]);
        return json(204, null);
      }
      case 'GET /me/notifications': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const limit = Math.min(Number(query.get('limit') ?? 20) || 20, 100);
        const all = inboxOf(userId).filter((n) => !(query.get('unreadOnly') === '1' && n.read));
        const cursor = query.get('cursor');
        const start = cursor ? all.findIndex((n) => n.id === cursor) + 1 : 0;
        const items = all.slice(start, start + limit);
        return json(200, {
          items,
          nextCursor: start + limit < all.length ? (items[items.length - 1]?.id ?? null) : null,
        });
      }
      case 'GET /me/notifications/unread-count':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(200, { unread: inboxOf(userId).filter((n) => !n.read).length });
      case 'POST /me/notifications/read': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const ids = Array.isArray(body.ids) ? (body.ids as string[]) : null;
        if (!ids && body.all !== true) return error(400, 'VALIDATION_ERROR', 'ids or all required');
        let updated = 0;
        for (const n of inboxOf(userId)) {
          if (!n.read && (!ids || ids.includes(n.id))) {
            n.read = true;
            n.readAt = new Date(now()).toISOString();
            updated++;
          }
        }
        return json(200, { updated, unread: inboxOf(userId).filter((n) => !n.read).length });
      }
      case 'DELETE /me/notifications/:id': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const list = inboxOf(userId);
        const i = list.findIndex((n) => n.id === id);
        if (i < 0) return error(404, 'NOT_FOUND', 'Notification not found');
        list.splice(i, 1);
        return json(200, { deleted: true });
      }
      case 'GET /me/notification-preferences':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(200, { items: prefItems(userId) });
      case 'PUT /me/notification-preferences': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const items = Array.isArray(body.items)
          ? (body.items as { type: string; channel: string; enabled: boolean }[])
          : [];
        if (!items.length) return error(400, 'VALIDATION_ERROR', 'items required');
        if (items.some((i) => i.type === 'system'))
          return error(400, 'NOTIFICATION_TYPE_LOCKED', 'System notifications cannot be disabled');
        const m = prefs.get(userId) ?? new Map<string, boolean>();
        for (const i of items) m.set(`${i.type}:${i.channel}`, Boolean(i.enabled));
        prefs.set(userId, m);
        return json(200, { items: prefItems(userId) });
      }
      case 'POST /me/push-tokens/unregister':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        pushTokens.delete(String(body.token ?? ''));
        return json(204, null);
      case 'POST /me/push-tokens': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        if (typeof body.token !== 'string' || body.token.length < 10)
          return error(400, 'VALIDATION_ERROR', 'Invalid token');
        pushTokens.set(body.token, userId);
        return json(204, null);
      }
      case 'POST /downloads': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const trackId = String(body.trackId ?? '');
        if (!TRACKS.some((t) => t.id === trackId))
          return error(404, 'NOT_FOUND', 'Track not found');
        const mine = downloads.get(userId) ?? new Map<string, string>();
        const existing = [...mine].find(([, t]) => t === trackId)?.[0];
        const licenseId = existing ?? mockId('d1', mine.size + 1 + downloads.size * 1000);
        mine.set(licenseId, trackId);
        downloads.set(userId, mine);
        return json(201, license(licenseId, trackId, true));
      }
      case 'GET /downloads':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        return json(200, {
          items: [...(downloads.get(userId) ?? [])].map(([l, t]) => license(l, t, false)),
          nextCursor: null,
        });
      case 'POST /downloads/validate': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const mine = downloads.get(userId) ?? new Map<string, string>();
        const ids = Array.isArray(body.ids) ? (body.ids as string[]) : [];
        const exp = new Date(now() + 30 * 24 * 3600_000).toISOString();
        return json(200, {
          valid: ids.filter((l) => mine.has(l)).map((id) => ({ id, licenseExpiresAt: exp })),
          revoked: ids.filter((l) => !mine.has(l)).map((id) => ({ id, reason: 'not_found' })),
        });
      }
      case 'DELETE /downloads/:id':
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        downloads.get(userId)?.delete(id);
        return json(204, null);
      // ---------- Kliplar va ringtonlar ----------
      case 'GET /videos': {
        const limit = Number(query.get('limit') ?? 20);
        const offset = Number(query.get('offset') ?? 0);
        const all = [...MOCK_VIDEOS].sort((a, b) =>
          (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
        );
        return json(200, { items: all.slice(offset, offset + limit), total: all.length });
      }
      case 'GET /videos/:id': {
        const d = mockVideoDetail(id);
        return d ? json(200, d) : error(404, 'NOT_FOUND', 'Video not found');
      }
      case 'POST /videos/:id/play':
      case 'GET /videos/:id/play': {
        if (!userId) return error(401, 'UNAUTHORIZED', 'Login required');
        const v = MOCK_VIDEOS.find((x) => x.id === id);
        if (!v) return error(404, 'NOT_FOUND', 'Video not found');
        const premium = Boolean(users.get(userId)?.premium);
        if (v.source === 'youtube') {
          // YouTube: pre-roll yo'q (YouTube o'zi monetizatsiya qiladi).
          return json(200, {
            kind: 'youtube',
            youtubeVideoId: 'dQw4w9WgXcQ',
            embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
            adFree: premium,
            backgroundPlay: premium,
            ad: null,
          });
        }
        // Ochiq demo HLS (Apple namunasi) — faqat mock rejim. Bepul foydalanuvchiga har HLS klipda pre-roll (POST).
        const ad = premium || req.method !== 'POST' ? null : mockVideoAd();
        return json(200, {
          kind: 'hls',
          url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
          expiresAt: new Date(now() + 3600_000).toISOString(),
          adFree: premium,
          backgroundPlay: premium,
          ad,
        });
      }
      case 'POST /videos/:id/views': {
        if (!userId) return error(401, 'UNAUTHORIZED', 'Login required');
        const v = MOCK_VIDEOS.find((x) => x.id === id);
        if (!v) return error(404, 'NOT_FOUND', 'Video not found');
        const counted = Number(body.watchedSec ?? 0) >= Math.min(30, (v.durationSec ?? 60) / 2);
        if (counted) v.viewCount += 1;
        return json(200, { counted });
      }
      case 'GET /tracks/:id/videos':
        return json(
          200,
          MOCK_VIDEOS.filter((v) => v.trackId === id),
        );
      case 'GET /artists/:id/videos':
        return json(
          200,
          MOCK_VIDEOS.filter((v) => v.artists.some((a) => a.id === id)),
        );
      case 'GET /tracks/:id/ringtones':
        return json(
          200,
          MOCK_RINGTONES.filter((r) => r.trackId === id),
        );
      case 'GET /artists/:id/ringtones':
        return json(
          200,
          MOCK_RINGTONES.filter((r) => r.artist?.id === id),
        );
      case 'GET /me/ringtones/quota':
        if (!userId) return error(401, 'UNAUTHORIZED', 'Login required');
        return json(200, ringtoneQuota(userId));
      case 'POST /ringtones/:id/download': {
        if (!userId) return error(401, 'UNAUTHORIZED', 'Login required');
        const r = MOCK_RINGTONES.find((x) => x.id === id);
        if (!r) return error(404, 'NOT_FOUND', 'Ringtone not found');
        const format = String(body.format ?? '');
        if (!['m4r', 'mp3', 'ogg'].includes(format))
          return error(400, 'VALIDATION_ERROR', 'Invalid format');
        const mine = ringtoneDownloads.get(userId) ?? new Set<string>();
        const q = ringtoneQuota(userId);
        if (!q.unlimited && !mine.has(id) && (q.remaining ?? 0) <= 0)
          return error(403, 'RINGTONE_QUOTA_EXCEEDED', 'Ringtone download limit reached', {
            limit: q.limit,
          });
        mine.add(id);
        ringtoneDownloads.set(userId, mine);
        r.downloadCount += 1;
        const mimeType =
          format === 'm4r' ? 'audio/mp4' : format === 'mp3' ? 'audio/mpeg' : 'audio/ogg';
        // Mock: demo audio fayli (haqiqiy API — imzolangan CDN havola).
        return json(200, {
          url: demoAudioUrl(0),
          format,
          mimeType,
          fileName: `${r.title}.${format}`,
          expiresAt: new Date(now() + 600_000).toISOString(),
          quota: ringtoneQuota(userId),
        });
      }
      default: {
        const oq = oqimMock.handle({
          method: req.method,
          parts,
          body,
          userId,
          premium: Boolean(userId && users.get(userId)?.premium),
          tracks: TRACKS,
          withLiked: withLiked(userId),
        });
        if (oq) return oq;
        const named = usernameRoutes.handle(req.method, parts, query, userId, body);
        if (named) return named;
        const social = socialMock.handle(socialCtx(req.method, route, parts, id, body, userId));
        return (
          social ??
          accountRoutes.handle(route, id, req, userId, body) ??
          listener.handle(req.method, parts, query, userId, body) ??
          error(404, 'NOT_FOUND', `No mock route for ${route}`)
        );
      }
    }
  }

  const transport: Transport = async (req) => {
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    const res = await applyMockState(req, () => handle(req));
    persist();
    return res;
  };

  return {
    transport,
    /** Testlar uchun: access tokenni muddatidan oldin bekor qiladi. */
    expireAccessTokens() {
      for (const v of access.values()) v.exp = 0;
    },
  };
}
