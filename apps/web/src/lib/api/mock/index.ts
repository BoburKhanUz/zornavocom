/**
 * Mock API: haqiqiy API tayyor bo'lguncha ilova to'liq mustaqil ishlashi uchun.
 * Interfeys haqiqiy klient bilan bir xil (ZornavoApi). Holat (layklar, pleylistlar, "sessiya")
 * localStorage'da saqlanadi — bu faqat demo ma'lumot, token emas.
 */
import { z } from 'zod';
import { writeCookie } from '@/lib/utils/cookies';
import {
  AUTH_COOKIES,
  DEFAULT_LOCALE,
  DEFAULT_PUBLIC_SETTINGS,
  LISTENER_FLAG_KEYS,
  LOCALES,
  emailLoginSchema,
  emailRegisterSchema,
  otpCodeSchema,
  uzPhoneSchema,
  type AlbumSummary,
  type ArtistSummary,
  type Locale,
  type NotificationPreferenceItem,
  type NotificationView,
  NOTIFICATION_TYPES,
  notificationDefaultEnabled,
  USER_NOTIFICATION_CHANNELS,
  type TrackSummary,
  type UserMe,
  type RingtoneQuota,
  type RingtoneSummary,
  type VideoDetail,
  type VideoSummary,
} from '@zornavo/shared';
import { env } from '../../env';
import { mockAdDue, mockVideoAd } from '../../ads/ads-mock';
import { rankBy } from '../../search/search';
import { ApiError, ERROR_CODES } from '../errors';
import type {
  AlbumDetail,
  ArtistDetail,
  Genre,
  HistoryItem,
  Lyrics,
  PlaylistDetail,
  PlaylistSummary,
  TrackDetail,
} from '../schemas';
import type { ZornavoApi } from '../types';
import {
  ALBUMS,
  ARTISTS,
  COLLECTIONS,
  GENRES,
  LYRICS,
  LYRICS_STEP_MS,
  MOCK_EMAIL_TOKEN,
  MOCK_OTP_CODE,
  PREMIERE,
  TRACKS,
  ids,
} from './seed';
import { createMockIdentityApi, type MockIdentityState } from './identities';
import { mockLegalDocument } from './legal';
import { MOCK_MFA_EMAIL } from './constants';
import { mockCover } from './covers';
import { createMockSocialApi } from './social';
import { createMockOqimApi, mockOqimCapabilities } from './oqim';
import { mockPersonaEntitlement } from './persona';
import { createMockUsernamesApi } from './usernames';
import {
  MOCK_RINGTONE_FREE_LIMIT,
  MOCK_RINGTONE_PERIOD_DAYS,
  RINGTONES,
  VIDEOS,
  mediaIds,
  type SeedVideo,
} from './media';

interface MockPlaylist {
  id: string;
  title: string;
  isPublic: boolean;
  description?: string | null;
  visibility?: 'public' | 'unlisted' | 'private';
  coverUrl?: string | null;
  trackIds: string[];
  createdAt: string;
}
/** Mock: bepul tarif soatlik skip limiti (real qiymat `settings.free_skip_limit_per_hour`dan). */
const MOCK_SKIP_LIMIT = 6;

const telegramStatus = (linked: boolean) => ({
  available: true,
  linked,
  username: linked ? 'zornavo_demo' : null,
  blocked: false,
});

interface MockDb extends MockIdentityState {
  user: UserMe | null;
  liked: string[];
  playlists: MockPlaylist[];
  following: string[];
  savedAlbums: string[];
  history: Array<{ trackId: string; playedAt: string }>;
  /** Bepul tarif skip vaqtlari (soatlik limit, `GET /tracks/:id/stream?skip=1`). */
  skips?: number[];
  /** `POST /plays` dublikatlari (clientEventId). */
  playIds?: string[];
  /** Demo/skrinshot: admin bayroqlari va ommaviy sozlamalarni almashtirish (masalan texnik ishlar banneri). */
  flagsOverride?: Record<string, boolean>;
  settingsOverride?: Record<string, unknown>;
  otpRequests: number[];
  /** Tasdiqlanmagan (ro'yxatdan o'tgan) emaillar. */
  pendingEmails?: string[];
  failedLogins: number;
  /** 2FA hali tasdiqlanmagan sessiya (MOCK_MFA_EMAIL bilan kirilgan). */
  mfaPending?: boolean;
  notifications?: NotificationView[];
  notificationPrefs?: NotificationPreferenceItem[];
  /** Telegram bot ulangan. */
  telegram?: boolean;
  /** Yuklangan rasmlar (mock): assetId → data URL. */
  uploads?: Record<string, string>;
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
/** Demo inbox: turli bildirishnoma turlari (matn klientda i18n orqali). */
const seedNotifications = (): NotificationView[] => {
  const n = (
    i: number,
    type: NotificationView['type'],
    titleKey: string,
    params: Record<string, unknown> | null,
    data: Record<string, unknown> | null,
    h: number,
    read = false,
  ): NotificationView => ({
    id: `00000000-0000-4000-8000-0000000f${String(i).padStart(4, '0')}`,
    type,
    titleKey,
    params,
    data,
    imageUrl: null,
    read,
    readAt: read ? hoursAgo(h - 0.5) : null,
    createdAt: hoursAgo(h),
  });
  return [
    n(
      1,
      'new_release',
      'notifications.new_release',
      { artist: 'Shahzoda', title: 'Yangi tong' },
      { route: `/album/${ids.album(2)}`, targetType: 'album', targetId: ids.album(2) },
      0.3,
    ),
    n(
      2,
      'comment_reply',
      'notifications.comment_reply',
      { actorName: 'Dilnoza', trackTitle: 'Toshkent oqshomi' },
      { trackId: ids.track(3) },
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
      { at: hoursAgo(50) },
      { kind: 'security', event: 'password_changed' },
      50,
      true,
    ),
    n(
      6,
      'payment',
      'notifications.billing.payment_failed',
      { code: null },
      { link: '/account/subscription' },
      72,
      true,
    ),
    n(
      7,
      'new_release',
      'notifications.new_release',
      { artist: 'Ozodbek Nazarbekov', title: 'Sevgi qo\u02bbshig\u02bbi' },
      { route: `/artist/${ids.artist(3)}` },
      120,
      true,
    ),
  ];
};

const STORAGE_KEY = 'zn-mock-db-v1';

const emptyDb = (): MockDb => ({
  user: null,
  liked: [ids.track(2), ids.track(4), ids.track(7), ids.track(13)],
  playlists: [
    {
      id: ids.playlist(1),
      title: 'Yoʻl musiqasi',
      isPublic: true,
      trackIds: [2, 7, 11, 13, 18].map(ids.track),
      createdAt: '2026-10-01T10:00:00Z',
    },
    {
      id: ids.playlist(2),
      title: 'Tungi Toshkent',
      isPublic: false,
      trackIds: [1, 6, 10, 14, 17].map(ids.track),
      createdAt: '2026-11-01T10:00:00Z',
    },
  ],
  following: [ids.artist(3), ids.artist(5)],
  savedAlbums: [ids.album(2)],
  history: [],
  otpRequests: [],
  failedLogins: 0,
});

function loadDb(): MockDb {
  if (typeof localStorage === 'undefined') return emptyDb();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...emptyDb(), ...(JSON.parse(raw) as Partial<MockDb>) } : emptyDb();
  } catch {
    return emptyDb();
  }
}

const locale = (): Locale => {
  const l = typeof document !== 'undefined' ? document.documentElement.lang : '';
  return (LOCALES as readonly string[]).includes(l) ? (l as Locale) : DEFAULT_LOCALE;
};
const bioLang = () => (locale() === 'ru' ? 'ru' : locale() === 'en' ? 'en' : 'uz');

const fail = (statusCode: number, code: string, message: string, details?: unknown): never => {
  throw new ApiError({ statusCode, code, message, details });
};

export function createMockApi(opts: { latencyMs?: number } = {}): ZornavoApi {
  const db = loadDb();
  const save = () => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    // Haqiqiy API kabi sessiya belgisi: server kirgan foydalanuvchini mehmondan shu cookie bilan ajratadi.
    writeCookie(AUTH_COOKIES.csrf, 'mock', db.user ? undefined : 0);
  };
  const latency = opts.latencyMs ?? env.mockLatencyMs;
  const delay = <T>(fn: () => T): Promise<T> =>
    new Promise((resolve, reject) => {
      const ms = latency > 0 ? latency * (0.6 + Math.random() * 0.8) : 0;
      setTimeout(() => {
        try {
          resolve(fn());
        } catch (e) {
          reject(e);
        }
      }, ms);
    });
  const sessionUser = (): UserMe =>
    db.user ?? fail(401, ERROR_CODES.unauthorized, 'Not authenticated');
  // API kabi: 2FA tasdiqlanmagan sessiya bilan istalgan himoyalangan so'rov — 403 MFA_REQUIRED (global 2FA oynasi ochiladi).
  const requireUser = (): UserMe => {
    const u = sessionUser();
    if (db.mfaPending) fail(403, 'MFA_REQUIRED', '2FA required');
    return u;
  };

  // ---------- Mapperlar ----------
  const artistSummary = (n: number): ArtistSummary => {
    const a = ARTISTS.find((x) => x.n === n)!;
    return {
      id: ids.artist(n),
      name: a.name,
      slug: a.slug,
      avatarUrl: mockCover(ids.artist(n)),
      verified: true,
    };
  };
  const albumSummary = (n: number): AlbumSummary => {
    const a = ALBUMS.find((x) => x.n === n)!;
    return {
      id: ids.album(n),
      title: a.title,
      type: a.type,
      coverUrl: mockCover(ids.album(n)),
      releaseDate: a.releaseDate,
      artists: [artistSummary(a.artist)],
    };
  };
  const trackSummary = (n: number): TrackSummary => {
    const tr = TRACKS.find((x) => x.n === n)!;
    const al = ALBUMS.find((x) => x.n === tr.album)!;
    return {
      id: ids.track(n),
      title: tr.title,
      durationSec: tr.durationSec,
      explicit: tr.explicit,
      coverUrl: mockCover(ids.album(tr.album)),
      artists: tr.artists.map(artistSummary),
      album: { id: ids.album(al.n), title: al.title },
      playCount: tr.plays,
      liked: db.user ? db.liked.includes(ids.track(n)) : undefined,
    };
  };
  const genre = (gid: string): Genre => {
    const g = GENRES.find((x) => x.id === gid)!;
    return { id: g.id, slug: g.slug, name: g.name[locale()], colors: g.colors };
  };
  const nOf = (id: string) => Number(id.slice(-12));
  const trackN = (id: string) => {
    const n = nOf(id);
    return TRACKS.some((x) => x.n === n) && id.startsWith('c')
      ? n
      : fail(404, ERROR_CODES.notFound, 'Track not found');
  };
  const durationOf = (ns: number[]) =>
    ns.reduce((s, n) => s + TRACKS.find((x) => x.n === n)!.durationSec, 0);

  const lyricsFor = (key?: string, kind?: 'synced' | 'plain'): Lyrics | null => {
    if (!key || !kind) return null;
    const lines = LYRICS[key] ?? [];
    return {
      synced: kind === 'synced',
      lines: lines.map((text, i) => ({
        timeMs: kind === 'synced' ? 1500 + i * LYRICS_STEP_MS : null,
        text,
      })),
    };
  };

  // ---------- Kliplar va ringtonlar ----------
  const ringtoneDownloads = new Set<string>();
  const videoSummary = (v: SeedVideo): VideoSummary => {
    const tr = TRACKS.find((x) => x.n === v.track)!;
    return {
      id: mediaIds.video(v.n),
      slug: `video-${v.n}`,
      title: v.title,
      type: v.type,
      source: v.source,
      thumbnailUrl: mockCover(ids.album(tr.album)),
      durationSec: v.durationSec,
      explicit: false,
      viewCount: v.views,
      publishedAt: v.publishedAt,
      artists: tr.artists.map(artistSummary),
      trackId: ids.track(tr.n),
      albumId: ids.album(tr.album),
    };
  };
  const videoN = (id: string) => {
    const v = VIDEOS.find((x) => mediaIds.video(x.n) === id || `video-${x.n}` === id);
    return v ?? fail(404, ERROR_CODES.notFound, 'Video not found');
  };
  const artistOfTrack = (n: number): number => TRACKS.find((x) => x.n === n)!.artists[0] ?? 0;
  const ringtoneSummary = (r: (typeof RINGTONES)[number]): RingtoneSummary => {
    const tr = TRACKS.find((x) => x.n === r.track)!;
    return {
      id: mediaIds.ringtone(r.n),
      title: r.title,
      durationSec: r.durationSec,
      artist: artistSummary(tr.artists[0] ?? 1),
      trackId: ids.track(tr.n),
      coverUrl: mockCover(ids.album(tr.album)),
      downloadCount: r.downloads,
      formats: ['m4r', 'mp3', 'ogg'],
    };
  };
  const ringtoneQuota = (): RingtoneQuota => {
    const premium = Boolean(db.user?.premium);
    const used = ringtoneDownloads.size;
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
          limit: MOCK_RINGTONE_FREE_LIMIT,
          used,
          remaining: Math.max(0, MOCK_RINGTONE_FREE_LIMIT - used),
          periodDays: MOCK_RINGTONE_PERIOD_DAYS,
        };
  };

  const collectionSummary = (c: (typeof COLLECTIONS)[number]): PlaylistSummary => ({
    id: ids.playlist(c.n),
    title: c.title,
    description: c.description,
    coverUrl: mockCover(ids.playlist(c.n)),
    owner: { id: ids.user(0), displayName: 'ZoʻrNavo' },
    trackCount: c.tracks.length,
    isPublic: true,
    editorial: true,
  });
  const userPlaylistSummary = (p: MockPlaylist): PlaylistSummary => {
    const first = p.trackIds[0];
    return {
      id: p.id,
      title: p.title,
      description: p.description ?? null,
      coverUrl:
        p.coverUrl ??
        (first
          ? mockCover(ids.album(TRACKS.find((x) => x.n === nOf(first))?.album ?? 1))
          : mockCover(p.id)),
      owner: { id: db.user?.id ?? ids.user(1), displayName: db.user?.displayName ?? '' },
      trackCount: p.trackIds.length,
      isPublic: p.isPublic,
      editorial: false,
      visibility: p.visibility ?? (p.isPublic ? 'public' : 'private'),
      isOwner: true,
      followed: false,
      shareToken: social.shareTokenOf(p.id),
    };
  };
  const social = createMockSocialApi({
    delay,
    fail,
    user: () => db.user,
    requireUser,
    locale,
    trackSummary,
    albumSummary,
    artistSummary,
    collectionSummary: (c) => collectionSummary(c),
    myPlaylists: () =>
      db.playlists.map((p) => ({ summary: userPlaylistSummary(p), trackNs: p.trackIds.map(nOf) })),
    liked: () => db.liked,
    following: () => db.following,
    savedAlbums: () => db.savedAlbums,
    setSavedAlbums: (next) => {
      db.savedAlbums = next;
      save();
    },
  });
  const usernames = createMockUsernamesApi({
    delay,
    fail,
    user: () => db.user,
    requireUser,
    patchUser: (patch) => {
      db.user = { ...requireUser(), ...patch };
      save();
    },
    profileOf: (userId) => social.api.user(userId),
  });
  const findUserPlaylist = (pid: string) =>
    db.playlists.find((p) => p.id === pid) ?? fail(404, ERROR_CODES.notFound, 'Playlist not found');

  const makeUser = (patch: Partial<UserMe>): UserMe => ({
    id: ids.user(Math.floor(Math.random() * 1e6) + 10),
    displayName: 'Tinglovchi',
    avatarUrl: null,
    phone: null,
    email: null,
    locale: locale(),
    roles: ['listener'],
    hideExplicit: false,
    createdAt: new Date().toISOString(),
    ...patch,
  });
  const signIn = (user: UserMe, isNewUser = false) => {
    db.user = user;
    db.failedLogins = 0;
    db.mfaPending = false;
    // Yangi "sessiya": kirish usullari foydalanuvchidan qayta yig'iladi; kirish step-up hisoblanmaydi (API kabi).
    db.identities = undefined;
    db.stepUpAt = undefined;
    save();
    return { user, isNewUser };
  };
  const captchaGate = (needed: boolean, token?: string) => {
    if (needed && !token) fail(403, ERROR_CODES.captchaRequired, 'Captcha required');
  };

  const ids_ = createMockIdentityApi({ state: db, save, requireUser });

  return {
    mode: 'mock',
    auth: {
      requestPhoneOtp: ({ phone, captchaToken }) =>
        delay(() => {
          const p = uzPhoneSchema.safeParse(phone);
          if (!p.success) fail(400, 'VALIDATION_ERROR', 'Invalid phone');
          const now = Date.now();
          db.otpRequests = db.otpRequests.filter((ts) => now - ts < 10 * 60_000);
          // 3-so'rovdan boshlab bot tekshiruvi talab qilinadi (API xatti-harakatini taqlid qiladi)
          captchaGate(db.otpRequests.length >= 2, captchaToken);
          db.otpRequests.push(now);
          save();
          if (process.env.NODE_ENV !== 'production')
            console.info(`[mock] SMS kod: ${MOCK_OTP_CODE}`);
          return { sent: true as const, retryAfterSec: 60, expiresInSec: 300 };
        }),
      verifyPhoneOtp: ({ phone, code, displayName }) =>
        delay(() => {
          if (!otpCodeSchema.safeParse(code).success || code !== MOCK_OTP_CODE)
            fail(400, ERROR_CODES.otpInvalid, 'Wrong code');
          const normalized = uzPhoneSchema.parse(phone);
          return signIn(
            makeUser({
              phone: normalized,
              displayName:
                displayName ?? `+998 ${normalized.slice(4, 6)} ••• •• ${normalized.slice(-2)}`,
            }),
            true,
          );
        }),
      emailLogin: ({ captchaToken, ...input }) =>
        delay(() => {
          captchaGate(db.failedLogins >= 3, captchaToken);
          if (db.pendingEmails?.includes(input.email.toLowerCase()))
            fail(403, 'EMAIL_NOT_VERIFIED', 'Email not verified');
          const p = emailLoginSchema.safeParse(input);
          if (!p.success || p.data.password.length < 8) {
            db.failedLogins += 1;
            save();
            fail(401, ERROR_CODES.invalidCredentials, 'Invalid credentials');
          }
          const user = makeUser({
            email: input.email,
            displayName: input.email.split('@')[0] ?? 'Tinglovchi',
          });
          if (MOCK_MFA_EMAIL && input.email.toLowerCase() === MOCK_MFA_EMAIL) {
            signIn(user);
            db.mfaPending = true;
            save();
            return { user, isNewUser: false, mfaRequired: true };
          }
          return signIn(user);
        }),
      emailRegister: ({ captchaToken, ...input }) =>
        delay(() => {
          captchaGate(false, captchaToken);
          const p = emailRegisterSchema.safeParse(input);
          if (!p.success) fail(400, 'VALIDATION_ERROR', 'Invalid input', z.flattenError(p.error));
          db.pendingEmails = [...(db.pendingEmails ?? []), input.email.toLowerCase()];
          save();
          if (process.env.NODE_ENV !== 'production')
            console.info(`[mock] tasdiqlash havolasi: /verify-email#token=${MOCK_EMAIL_TOKEN}`);
          return { status: 'accepted' as const };
        }),
      verifyEmail: (token) =>
        delay(() => {
          if (token !== MOCK_EMAIL_TOKEN) fail(400, 'INVALID_EMAIL_TOKEN', 'Invalid token');
          const email = db.pendingEmails?.pop() ?? 'demo@zornavo.uz';
          save();
          return { status: 'verified' as const, email };
        }),
      resendVerification: () => delay(() => ({ status: 'accepted' as const })),
      forgotPassword: () =>
        delay(() => {
          if (process.env.NODE_ENV !== 'production')
            console.info(`[mock] parolni tiklash: /reset-password#token=${MOCK_EMAIL_TOKEN}`);
          return { status: 'accepted' as const };
        }),
      resetPassword: ({ token }) =>
        delay(() => {
          if (token !== MOCK_EMAIL_TOKEN) fail(400, 'INVALID_EMAIL_TOKEN', 'Invalid token');
        }),
      changePassword: ({ currentPassword }) =>
        delay(() => {
          requireUser();
          if (currentPassword.length < 8)
            fail(401, ERROR_CODES.invalidCredentials, 'Wrong password');
          return { revoked: 0 };
        }),
      requestEmailChange: () => delay(() => (requireUser(), { status: 'accepted' as const })),
      confirmEmailChange: (token) =>
        delay(() => {
          if (token !== MOCK_EMAIL_TOKEN) fail(400, 'INVALID_EMAIL_TOKEN', 'Invalid token');
          return { status: 'verified' as const, email: db.user?.email ?? 'demo@zornavo.uz' };
        }),
      stepUp: (body) => delay(() => ids_.stepUp(body)),
      // Demo: 2FA kodi MOCK_OTP_CODE yoki tiklash kodi `demo-code`.
      verifyMfa: (code) =>
        delay(() => {
          const user = sessionUser();
          if (code !== MOCK_OTP_CODE && code !== 'demo-code')
            fail(400, 'MFA_INVALID_CODE', 'Invalid code');
          db.mfaPending = false;
          save();
          return { user, mfaRequired: false };
        }),
      google: () =>
        delay(() =>
          signIn(makeUser({ email: 'demo@gmail.com', displayName: 'Google foydalanuvchi' })),
        ),
      apple: (input) =>
        delay(() =>
          signIn(makeUser({ displayName: input.fullName?.givenName ?? 'Apple foydalanuvchi' })),
        ),
      telegram: (input) =>
        delay(() =>
          signIn(makeUser({ displayName: input.first_name ?? input.username ?? 'Telegram' })),
        ),
      telegramBotStart: () =>
        delay(() => ({
          requestId: 'mock-telegram-request-0001',
          url: 'https://t.me/zornavo_demo_bot?start=demo',
          expiresInSec: 600,
        })),
      telegramBotVerify: ({ code }) =>
        delay(() => {
          if (code !== MOCK_OTP_CODE) fail(400, ERROR_CODES.otpInvalid, 'Invalid code');
          db.telegram = true;
          return signIn(makeUser({ displayName: 'Telegram' }));
        }),
      refresh: () => delay(() => void requireUser()),
      logout: () =>
        delay(() => {
          db.user = null;
          db.mfaPending = false;
          save();
        }),
      logoutAll: () =>
        delay(() => {
          db.user = null;
          save();
          return { revoked: 1 };
        }),
      sessions: () =>
        delay(() => {
          requireUser();
          const now = new Date().toISOString();
          return [
            {
              id: '00000000-0000-4000-8000-000000000001',
              deviceName: null,
              platform: 'web' as const,
              ip: '127.0.0.1',
              city: 'Toshkent',
              countryCode: 'UZ',
              userAgent: typeof navigator === 'undefined' ? null : navigator.userAgent,
              createdAt: now,
              lastUsedAt: now,
              current: true,
            },
          ];
        }),
      revokeSession: () => delay(() => void requireUser()),
      revokeOtherSessions: () => delay(() => (requireUser(), { revoked: 0 })),
      identities: () => delay(() => ids_.identities()),
      requestStepUpSms: () => delay(() => ids_.requestStepUpSms()),
      linkPhoneRequest: (phone) => delay(() => ids_.linkPhoneRequest(phone)),
      linkPhoneVerify: (input) => delay(() => ids_.linkPhoneVerify(input)),
      linkEmail: (input) => delay(() => ids_.linkEmail(input)),
      linkGoogle: () => delay(() => ids_.linkGoogle()),
      linkApple: () => delay(() => ids_.linkApple()),
      linkTelegram: (input) => delay(() => ids_.linkTelegram(input)),
      unlinkIdentity: (id) => delay(() => ids_.unlinkIdentity(id)),
    },
    me: () => delay(() => requireUser()),
    uploadImage: (file, _usage, _filename) =>
      new Promise<string>((resolve, reject) => {
        requireUser();
        const reader = new FileReader();
        reader.onerror = () =>
          reject(
            new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'read failed' }),
          );
        reader.onload = () => {
          const id = `00000000-0000-4000-9000-${String(Date.now()).slice(-12).padStart(12, '0')}`;
          db.uploads = { ...(db.uploads ?? {}), [id]: String(reader.result) };
          save();
          resolve(id);
        };
        reader.readAsDataURL(file);
      }),
    setAvatar: (assetId) =>
      delay(() => {
        const url = assetId
          ? (db.uploads?.[assetId] ?? fail(400, 'INVALID_AVATAR_ASSET', 'Asset not found'))
          : null;
        const user = { ...requireUser(), avatarUrl: url };
        db.user = user;
        save();
        return user;
      }),
    updateMe: (patch) =>
      delay(() => {
        const { showSupporterBadges, personalizedRecommendations, audioQuality, ...profile } =
          patch;
        const prev = requireUser();
        const prefs = {
          audioQuality: 'auto' as const,
          privateSession: false,
          privateSessionExpiresAt: null,
          showSupporterBadges: true,
          personalizedRecommendations: true,
          ...prev.preferences,
        };
        const user: UserMe = {
          ...prev,
          ...profile,
          preferences: {
            ...prefs,
            ...(audioQuality !== undefined ? { audioQuality } : {}),
            ...(showSupporterBadges !== undefined ? { showSupporterBadges } : {}),
            ...(personalizedRecommendations !== undefined ? { personalizedRecommendations } : {}),
          },
        };
        db.user = user;
        save();
        return user;
      }),

    home: () =>
      delay(() => {
        const l = locale();
        return {
          premiere: {
            album: albumSummary(PREMIERE.album),
            tagline: PREMIERE.tagline[l],
            description: PREMIERE.description[l],
          },
          trending: [...TRACKS]
            .sort((a, b) => b.plays - a.plays)
            .slice(0, 10)
            .map((x) => trackSummary(x.n)),
          newReleases: [...ALBUMS]
            .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate))
            .map((a) => albumSummary(a.n)),
          collections: COLLECTIONS.map(collectionSummary),
          popularArtists: [...ARTISTS]
            .sort((a, b) => b.monthlyListeners - a.monthlyListeners)
            .map((a) => artistSummary(a.n)),
          genres: GENRES.map((g) => genre(g.id)),
          banners: COLLECTIONS.slice(0, 3).map((c) => {
            const p = collectionSummary(c);
            return {
              id: `banner-${p.id}`,
              title: p.title,
              subtitle: p.description,
              imageUrl: p.coverUrl,
              target: { type: 'playlist' as const, id: p.id },
            };
          }),
          blocks: null,
          sections: [],
        };
      }),
    track: (id) =>
      delay((): TrackDetail => {
        const n = trackN(id);
        const tr = TRACKS.find((x) => x.n === n)!;
        const al = ALBUMS.find((x) => x.n === tr.album)!;
        return {
          ...trackSummary(n),
          genre: genre(tr.genre),
          releaseDate: al.releaseDate,
          likeCount: tr.likes + (db.liked.includes(id) ? 1 : 0),
          lyrics: lyricsFor(tr.lyricsKey, tr.lyrics),
          credits: [
            ...tr.artists.map((a) => ({
              role: 'performer' as const,
              name: ARTISTS.find((x) => x.n === a)!.name,
            })),
            { role: 'lyrics', name: 'Sardor Rahimov' },
            { role: 'music', name: ARTISTS.find((x) => x.n === tr.artists[0])!.name },
          ],
          moreByArtist: TRACKS.filter((x) => x.artists.includes(tr.artists[0]!) && x.n !== n).map(
            (x) => trackSummary(x.n),
          ),
        };
      }),
    artist: (id) =>
      delay((): ArtistDetail => {
        const n = nOf(id);
        const a = id.startsWith('a') ? ARTISTS.find((x) => x.n === n) : undefined;
        if (!a) return fail(404, ERROR_CODES.notFound, 'Artist not found');
        const genresOf = new Set(TRACKS.filter((x) => x.artists.includes(n)).map((x) => x.genre));
        return {
          ...artistSummary(n),
          bio: a.bio[bioLang()],
          followers: a.followers + (db.following.includes(id) ? 1 : 0),
          monthlyListeners: a.monthlyListeners,
          following: db.user ? db.following.includes(id) : undefined,
          topTracks: TRACKS.filter((x) => x.artists.includes(n))
            .sort((x, y) => y.plays - x.plays)
            .map((x) => trackSummary(x.n)),
          albums: ALBUMS.filter((x) => x.artist === n)
            .sort((x, y) => y.releaseDate.localeCompare(x.releaseDate))
            .map((x) => albumSummary(x.n)),
          related: ARTISTS.filter(
            (x) =>
              x.n !== n && TRACKS.some((tr) => tr.artists.includes(x.n) && genresOf.has(tr.genre)),
          ).map((x) => artistSummary(x.n)),
        };
      }),
    album: (id) =>
      delay((): AlbumDetail => {
        const n = nOf(id);
        const a = id.startsWith('b') ? ALBUMS.find((x) => x.n === n) : undefined;
        if (!a) return fail(404, ERROR_CODES.notFound, 'Album not found');
        const tracks = TRACKS.filter((x) => x.album === n);
        return {
          ...albumSummary(n),
          tracks: tracks.map((x) => trackSummary(x.n)),
          totalDurationSec: durationOf(tracks.map((x) => x.n)),
          label: a.label,
          genre: genre(a.genre),
          moreByArtist: ALBUMS.filter((x) => x.artist === a.artist && x.n !== n).map((x) =>
            albumSummary(x.n),
          ),
        };
      }),
    playlist: (id) =>
      delay((): PlaylistDetail => {
        const c = COLLECTIONS.find((x) => ids.playlist(x.n) === id);
        if (c)
          return {
            ...collectionSummary(c),
            followed: Boolean(db.user) && social.followedPlaylistIds().includes(id),
            tracks: c.tracks.map(trackSummary),
            totalDurationSec: durationOf(c.tracks),
          };
        const idx = db.playlists.findIndex((p) => p.id === id);
        const p = db.playlists[idx];
        if (!p) return fail(404, ERROR_CODES.notFound, 'Playlist not found');
        const ns = p.trackIds.map(nOf);
        return {
          ...userPlaylistSummary(p),
          tracks: ns.map(trackSummary),
          totalDurationSec: durationOf(ns),
        };
      }),
    genres: () => delay(() => GENRES.map((g) => genre(g.id))),
    genre: (id) =>
      delay(() => {
        const g =
          GENRES.find((x) => x.id === id) ?? fail(404, ERROR_CODES.notFound, 'Genre not found');
        const tracks = TRACKS.filter((x) => x.genre === g.id).sort((a, b) => b.plays - a.plays);
        const artistNs = [...new Set(tracks.flatMap((x) => x.artists))];
        return {
          ...genre(g.id),
          topTracks: tracks.map((x) => trackSummary(x.n)),
          albums: ALBUMS.filter((x) => x.genre === g.id).map((x) => albumSummary(x.n)),
          artists: artistNs.map(artistSummary),
          playlists: COLLECTIONS.filter((c) =>
            c.tracks.some((n) => tracks.some((x) => x.n === n)),
          ).map(collectionSummary),
        };
      }),
    chart: (period) =>
      delay(() => {
        const factor = { daily: 0, weekly: 1, monthly: 2 }[period];
        const sorted = [...TRACKS].sort(
          (a, b) =>
            b.plays * (b.n % 3 === factor ? 1.4 : 1) - a.plays * (a.n % 3 === factor ? 1.4 : 1),
        );
        return {
          period,
          updatedAt: new Date().toISOString(),
          items: sorted.map((x, i) => ({
            rank: i + 1,
            previousRank:
              (x.n * 7 + factor) % 9 === 0
                ? null
                : Math.max(1, i + 1 + (((x.n * 5 + factor) % 7) - 3)),
            track: trackSummary(x.n),
          })),
        };
      }),
    search: (q, o) =>
      delay(() => {
        const limit = o?.limit ?? 20;
        const query = q.trim();
        if (!query) return { tracks: [], artists: [], albums: [], playlists: [], videos: [] };
        const artistName = (n: number) => ARTISTS.find((a) => a.n === n)!.name;
        return {
          tracks: rankBy(
            TRACKS,
            query,
            (x) => [
              x.title,
              ...x.artists.map(artistName),
              `${artistName(x.artists[0]!)} ${x.title}`,
            ],
            (x) => Math.log10(x.plays),
          )
            .slice(0, limit)
            .map((x) => trackSummary(x.n)),
          artists: rankBy(
            ARTISTS,
            query,
            (a) => [a.name],
            (a) => Math.log10(a.followers),
          )
            .slice(0, limit)
            .map((a) => artistSummary(a.n)),
          albums: rankBy(ALBUMS, query, (a) => [a.title, artistName(a.artist)])
            .slice(0, limit)
            .map((a) => albumSummary(a.n)),
          playlists: rankBy(COLLECTIONS, query, (c) => [c.title, c.description])
            .slice(0, limit)
            .map(collectionSummary),
          videos: rankBy(VIDEOS, query, (v) => [
            v.title,
            artistName(artistOfTrack(v.track)),
            `${artistName(artistOfTrack(v.track))} ${v.title}`,
          ])
            .slice(0, limit)
            .map(videoSummary),
        };
      }),
    stream: (trackId, o) =>
      delay(() => {
        const u = requireUser();
        if (o?.skip && MOCK_SKIP_LIMIT > 0 && !mockPersonaEntitlement(Boolean(u.premium)).premium) {
          const now = Date.now();
          const used = (db.skips ?? []).filter((t) => now - t < 3600_000);
          if (used.length >= MOCK_SKIP_LIMIT) {
            const retryAfterSec = Math.max(1, Math.ceil((used[0]! + 3600_000 - now) / 1000));
            fail(429, 'SKIP_LIMIT_REACHED', 'Soatlik skip limiti tugadi', {
              retryAfterSec,
              limit: MOCK_SKIP_LIMIT,
            });
          }
          db.skips = [...used, now];
          save();
        }
        const n = trackN(trackId);
        return {
          url: `/audio/demo-${((n - 1) % 4) + 1}/index.m3u8`,
          type: 'hls' as const,
          quality: 'normal' as const,
          expiresAt: null,
          // Reklama navbati (server `ad_frequency_tracks` hisobini taqlid qiladi — lib/ads/ads-mock).
          adDue: mockAdDue(),
          // demo: har xil balandlikdagi treklar (normallashtirishni sinash uchun)
          gainDb: [-3.5, 1.2, -6, 0][(n - 1) % 4]!,
        };
      }),
    entitlements: () =>
      delay(() => {
        const user = requireUser();
        const persona = mockPersonaEntitlement(Boolean(user.premium));
        const premium = persona.premium;
        return {
          premium,
          allFreeMode: false,
          shuffleOnly: !premium,
          trialEndsAt: persona.trialEndsAt,
          maxQuality: premium ? ('high' as const) : ('normal' as const),
          skipLimitPerHour: premium ? null : 6,
          skipsRemaining: premium ? null : 6,
          adsEnabled: !premium,
          offline: { allowed: premium, maxDevices: 3, licenseDays: 30 },
          hideExplicit: user.hideExplicit,
          ...mockOqimCapabilities(user),
        };
      }),

    library: {
      likedTracks: () =>
        delay(() => {
          requireUser();
          return [...db.liked].reverse().map((id) => trackSummary(nOf(id)));
        }),
      likeTrack: (id) =>
        delay(() => {
          requireUser();
          trackN(id);
          if (!db.liked.includes(id)) db.liked.push(id);
          save();
        }),
      unlikeTrack: (id) =>
        delay(() => {
          requireUser();
          db.liked = db.liked.filter((x) => x !== id);
          save();
        }),
      playlists: () =>
        delay(() => {
          requireUser();
          // API `/me/playlists` — o'ziniki + obuna bo'lingan pleylistlar.
          const followed = social
            .followedPlaylistIds()
            .flatMap((pid) => COLLECTIONS.filter((c) => ids.playlist(c.n) === pid))
            .map((c) => ({ ...collectionSummary(c), followed: true }));
          return [...db.playlists.map((p) => userPlaylistSummary(p)), ...followed];
        }),
      createPlaylist: ({ title, isPublic = false }) =>
        delay(() => {
          requireUser();
          const p: MockPlaylist = {
            id: ids.playlist(1000 + Math.floor(Math.random() * 1e8)),
            title: title.trim().slice(0, 100),
            isPublic,
            trackIds: [],
            createdAt: new Date().toISOString(),
          };
          db.playlists.unshift(p);
          save();
          return userPlaylistSummary(p);
        }),
      deletePlaylist: (pid) =>
        delay(() => {
          requireUser();
          db.playlists = db.playlists.filter((p) => p.id !== pid);
          save();
        }),
      addToPlaylist: (pid, trackIds) =>
        delay(() => {
          requireUser();
          const p = findUserPlaylist(pid);
          for (const id of trackIds) if (!p.trackIds.includes(id)) p.trackIds.push(id);
          save();
        }),
      removeFromPlaylist: (pid, trackId) =>
        delay(() => {
          requireUser();
          const p = findUserPlaylist(pid);
          p.trackIds = p.trackIds.filter((x) => x !== trackId);
          save();
        }),
      reorderPlaylist: (pid, trackIds) =>
        delay(() => {
          requireUser();
          const p = findUserPlaylist(pid);
          p.trackIds = trackIds.filter((x) => p.trackIds.includes(x));
          save();
        }),
      updatePlaylist: (pid, patch) =>
        delay(() => {
          requireUser();
          const p = findUserPlaylist(pid);
          if (patch.title !== undefined) p.title = patch.title.trim().slice(0, 200);
          if (patch.description !== undefined) p.description = patch.description?.trim() || null;
          if (patch.visibility) {
            p.visibility = patch.visibility;
            p.isPublic = patch.visibility === 'public';
          }
          save();
          return userPlaylistSummary(p);
        }),
      setPlaylistCover: (pid, assetId) =>
        delay(() => {
          requireUser();
          const p = findUserPlaylist(pid);
          p.coverUrl = assetId
            ? (db.uploads?.[assetId] ?? fail(400, 'INVALID_COVER_ASSET', 'Asset not found'))
            : null;
          save();
          return userPlaylistSummary(p);
        }),
      followedArtists: () =>
        delay(() => {
          requireUser();
          return db.following.map((id) => artistSummary(nOf(id)));
        }),
      followArtist: (id) =>
        delay(() => {
          requireUser();
          if (!db.following.includes(id)) db.following.push(id);
          save();
        }),
      unfollowArtist: (id) =>
        delay(() => {
          requireUser();
          db.following = db.following.filter((x) => x !== id);
          save();
        }),
      savedAlbums: () =>
        delay(() => {
          requireUser();
          return db.savedAlbums.map((id) => albumSummary(nOf(id)));
        }),
      history: () =>
        delay((): HistoryItem[] => {
          requireUser();
          return db.history
            .slice(0, 50)
            .map((h) => ({ playedAt: h.playedAt, track: trackSummary(nOf(h.trackId)) }));
        }),
      recordPlay: (event) =>
        delay(() => {
          requireUser();
          db.history = [
            { trackId: event.trackId, playedAt: new Date().toISOString() },
            ...db.history.filter((h) => h.trackId !== event.trackId),
          ].slice(0, 100);
          save();
        }),
    },
    listener: {
      recordPlays: (events) =>
        delay(() => {
          requireUser();
          const seen = new Set(db.playIds ?? []);
          let accepted = 0;
          let duplicates = 0;
          let counted = 0;
          const rejected: { index: number; clientEventId: string | null; code: string }[] = [];
          events.forEach((e, index) => {
            if (!TRACKS.some((t) => ids.track(t.n) === e.trackId)) {
              rejected.push({ index, clientEventId: e.clientEventId, code: 'TRACK_NOT_FOUND' });
              return;
            }
            if (seen.has(e.clientEventId)) {
              duplicates++;
              return;
            }
            seen.add(e.clientEventId);
            accepted++;
            if (e.durationListenedMs >= 30_000) counted++;
            // API: tarixda 5 soniyadan qisqa tinglashlar ko'rinmaydi.
            if (e.durationListenedMs >= 5000)
              db.history = [
                { trackId: e.trackId, playedAt: e.occurredAt },
                ...db.history.filter((h) => h.trackId !== e.trackId),
              ].slice(0, 100);
          });
          db.playIds = [...seen].slice(-2000);
          save();
          return { accepted, duplicates, counted, rejected };
        }),
      clearHistory: () =>
        delay(() => {
          requireUser();
          db.history = [];
          save();
        }),
      flags: () =>
        delay(() => ({
          ...Object.fromEntries(LISTENER_FLAG_KEYS.map((k) => [k, true])),
          ...db.flagsOverride,
        })),
      publicSettings: () =>
        delay(() => ({
          ...DEFAULT_PUBLIC_SETTINGS,
          telegram_bot: 'zornavo_demo_bot',
          otp_telegram_first: true,
          free_skip_limit_per_hour: MOCK_SKIP_LIMIT,
          ads_enabled: true,
          welcome_trial_days: 30,
          ...db.settingsOverride,
        })),
    },
    notifications: {
      list: (o = {}) =>
        delay(() => {
          requireUser();
          const all = (db.notifications ??= seedNotifications()).filter(
            (x) => !o.unreadOnly || !x.read,
          );
          const limit = o.limit ?? 20;
          const start = o.cursor ? all.findIndex((x) => x.id === o.cursor) + 1 : 0;
          const items = all.slice(start, start + limit);
          return {
            items,
            nextCursor: start + limit < all.length ? (items[items.length - 1]?.id ?? null) : null,
          };
        }),
      unreadCount: () =>
        delay(() => {
          requireUser();
          return (db.notifications ??= seedNotifications()).filter((x) => !x.read).length;
        }),
      markRead: (markIds) =>
        delay(() => {
          requireUser();
          const list = (db.notifications ??= seedNotifications());
          for (const x of list)
            if (markIds.includes(x.id) && !x.read)
              Object.assign(x, { read: true, readAt: new Date().toISOString() });
          save();
          return { unread: list.filter((x) => !x.read).length };
        }),
      markAllRead: () =>
        delay(() => {
          requireUser();
          for (const x of (db.notifications ??= seedNotifications()))
            if (!x.read) Object.assign(x, { read: true, readAt: new Date().toISOString() });
          save();
          return { unread: 0 };
        }),
      remove: (id) =>
        delay(() => {
          requireUser();
          const before = (db.notifications ??= seedNotifications()).length;
          db.notifications = db.notifications.filter((x) => x.id !== id);
          if (db.notifications.length === before) fail(404, 'NOT_FOUND', 'Not found');
          save();
        }),
      telegram: () => delay(() => (requireUser(), telegramStatus(Boolean(db.telegram)))),
      // Demo: havola olinishi bilan ulangan hisoblanadi (haqiqiy rejimda — botda Start bosilganda).
      telegramLink: () =>
        delay(() => {
          requireUser();
          db.telegram = true;
          save();
          return { url: 'https://t.me/zornavo_demo_bot?start=demo', expiresInSec: 600 };
        }),
      telegramUnlink: () =>
        delay(() => {
          requireUser();
          db.telegram = false;
          save();
          return telegramStatus(false);
        }),
      preferences: () =>
        delay(() => {
          requireUser();
          const stored = db.notificationPrefs ?? [];
          return NOTIFICATION_TYPES.filter((t) => t !== 'system').flatMap((type) =>
            USER_NOTIFICATION_CHANNELS.map((channel) => ({
              type,
              channel,
              enabled:
                stored.find((p) => p.type === type && p.channel === channel)?.enabled ??
                notificationDefaultEnabled(type, channel),
            })),
          );
        }),
      updatePreferences: (items) =>
        delay(() => {
          requireUser();
          if (items.some((i) => i.type === 'system'))
            fail(400, 'NOTIFICATION_TYPE_LOCKED', 'System notifications cannot be disabled');
          const stored = (db.notificationPrefs ??= []);
          for (const i of items) {
            const ex = stored.find((p) => p.type === i.type && p.channel === i.channel);
            if (ex) ex.enabled = i.enabled;
            else stored.push({ ...i });
          }
          save();
          return NOTIFICATION_TYPES.filter((t) => t !== 'system').flatMap((type) =>
            USER_NOTIFICATION_CHANNELS.map((channel) => ({
              type,
              channel,
              enabled:
                stored.find((p) => p.type === type && p.channel === channel)?.enabled ??
                notificationDefaultEnabled(type, channel),
            })),
          );
        }),
    },
    social: social.api,
    oqim: createMockOqimApi({ delay, fail, user: () => db.user, requireUser, trackSummary }),
    usernames,
    videos: {
      list: (o) =>
        delay(() => {
          const all = [...VIDEOS].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
          const off = o?.offset ?? 0;
          return {
            items: all.slice(off, off + (o?.limit ?? 20)).map(videoSummary),
            total: all.length,
          };
        }),
      get: (id) =>
        delay((): VideoDetail => {
          const v = videoN(id);
          const tr = TRACKS.find((x) => x.n === v.track)!;
          const artist = artistOfTrack(v.track);
          return {
            ...videoSummary(v),
            description: v.description,
            likeCount: Math.round(v.views / 40),
            track: trackSummary(tr.n),
            more: VIDEOS.filter((x) => x.n !== v.n && artistOfTrack(x.track) === artist).map(
              videoSummary,
            ),
          };
        }),
      forTrack: (id) =>
        delay(() => VIDEOS.filter((v) => ids.track(v.track) === id).map(videoSummary)),
      forArtist: (id) =>
        delay(() =>
          VIDEOS.filter((v) => ids.artist(artistOfTrack(v.track)) === id).map(videoSummary),
        ),
      play: (id) =>
        delay(() => {
          requireUser();
          const v = videoN(id);
          const premium = Boolean(db.user?.premium);
          if (v.source === 'youtube')
            return {
              kind: 'youtube' as const,
              youtubeVideoId: 'dQw4w9WgXcQ',
              embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
              adFree: premium,
              backgroundPlay: premium,
              ad: null, // YouTube: pre-roll yo'q (YouTube o'zi monetizatsiya qiladi)
            };
          // Mock: haqiqiy fayl yo'q — pleyer xato holatini ko'rsatadi (API'da imzolangan HLS master).
          return {
            kind: 'hls' as const,
            url: `${location.origin}/mock-hls/${v.n}/master.m3u8`,
            expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
            adFree: premium,
            backgroundPlay: premium,
            ad: premium ? null : mockVideoAd(),
          };
        }),
      reportView: (id, watchedSec) =>
        delay(() => {
          requireUser();
          const v = videoN(id);
          const counted = watchedSec >= Math.min(30, (v.durationSec ?? 60) / 2);
          if (counted) v.views += 1;
          return { counted };
        }),
    },
    ringtones: {
      forTrack: (id) =>
        delay(() => RINGTONES.filter((r) => ids.track(r.track) === id).map(ringtoneSummary)),
      forArtist: (id) =>
        delay(() =>
          RINGTONES.filter((r) => ids.artist(artistOfTrack(r.track)) === id).map(ringtoneSummary),
        ),
      quota: () =>
        delay(() => {
          requireUser();
          return ringtoneQuota();
        }),
      download: (id, format) =>
        delay(() => {
          requireUser();
          const r =
            RINGTONES.find((x) => mediaIds.ringtone(x.n) === id) ??
            fail(404, ERROR_CODES.notFound, 'Not found');
          const q = ringtoneQuota();
          if (!q.unlimited && !ringtoneDownloads.has(id) && (q.remaining ?? 0) <= 0)
            fail(403, 'RINGTONE_QUOTA_EXCEEDED', 'Ringtone download limit reached', {
              limit: q.limit,
            });
          ringtoneDownloads.add(id);
          r.downloads += 1;
          const mime = { m4r: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg' }[format];
          return {
            url: `${location.origin}/mock-ringtones/${r.n}.${format}`,
            format,
            mimeType: mime,
            fileName: `${r.title}.${format}`,
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            quota: ringtoneQuota(),
          };
        }),
    },
    legal: {
      document: (slug, loc) => delay(() => mockLegalDocument(slug, loc)),
      updates: () => delay(() => []),
      acceptance: () =>
        delay(() => {
          requireUser();
          return { items: [], needsAcceptance: false };
        }),
      accept: () =>
        delay(() => {
          requireUser();
          return { items: [], needsAcceptance: false };
        }),
    },
  };
}

/** Testlar uchun: mock holatini tozalash. */
export function resetMockDb() {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
}
