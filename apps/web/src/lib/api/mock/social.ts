/**
 * Mock ijtimoiy qatlam: izohlar, tavsiyalar, radio, kayfiyatlar, obunalar, ommaviy profillar, ulashish.
 * Holat alohida localStorage kalitida (faqat demo ma'lumot). API xatti-harakatini taqlid qiladi:
 * `pending` izoh faqat muallifga ko'rinadi, o'z izohini o'chirish, soatlik limit, o'ziga obuna taqiqlangan.
 */
import {
  SHARE_TOKEN_RE,
  type AlbumSummary,
  type ArtistSummary,
  type ClientGenre,
  type ClientPlaylistDetail,
  type ClientPlaylistSummary,
  type CommentView,
  type Locale,
  type PublicUserSummary,
  type ShareableType,
  type TrackSummary,
  type UserMe,
} from '@zornavo/shared';
import { ALBUMS, ARTISTS, COLLECTIONS, TRACKS, ids } from './seed';
import type { SocialApi } from '../social';
import { mockUsernameOf } from './usernames';
import { mockCover } from './covers';

interface MockComment {
  id: string;
  trackId: string;
  userId: string;
  displayName: string;
  body: string;
  parentId: string | null;
  rootId: string | null;
  createdAt: string;
  likeCount: number;
  timestampMs: number | null;
  status: 'published' | 'pending';
  artistN?: number;
}
interface SocialDb {
  comments: MockComment[];
  likedComments: string[];
  followedPlaylists: string[];
  followedUsers: string[];
  shortLinks: Record<string, { type: ShareableType; id: string }>;
  rotatedTokens: Record<string, string>;
  commentTimes: number[];
}

export interface MockSocialCtx {
  delay<T>(fn: () => T): Promise<T>;
  fail(statusCode: number, code: string, message: string): never;
  user(): UserMe | null;
  requireUser(): UserMe;
  locale(): Locale;
  trackSummary(n: number): TrackSummary;
  albumSummary(n: number): AlbumSummary;
  artistSummary(n: number): ArtistSummary;
  collectionSummary(c: (typeof COLLECTIONS)[number]): ClientPlaylistSummary;
  /** Joriy foydalanuvchi pleylistlari (mock asosiy holatidan). */
  myPlaylists(): Array<{ summary: ClientPlaylistSummary; trackNs: number[] }>;
  liked(): string[];
  following(): string[];
  savedAlbums(): string[];
  setSavedAlbums(ids: string[]): void;
}

const KEY = 'zn-mock-social-v1';
const COMMENT_LIMIT_PER_HOUR = 20;
const BLOCKED = ['spam', 'reklama'];
const DEMO_USERS: Array<{ n: number; name: string }> = [
  { n: 201, name: 'Dilnoza' },
  { n: 202, name: 'Jasur' },
  { n: 203, name: 'Malika' },
  { n: 204, name: 'Sardor' },
  { n: 205, name: 'Nodira' },
];
const MOODS: Array<{
  id: string;
  colors: [string, string];
  name: Record<Locale, string>;
  pick: (n: number) => boolean;
}> = [
  {
    id: 'f0000000-0000-4000-8000-000000000001',
    colors: ['#f59e0b', '#7c2d12'],
    name: { 'uz-Latn': 'Quvnoq', 'uz-Cyrl': 'Қувноқ', ru: 'Весёлое', en: 'Happy' },
    pick: (n) => n % 3 === 0,
  },
  {
    id: 'f0000000-0000-4000-8000-000000000002',
    colors: ['#6366f1', '#1e1b4b'],
    name: { 'uz-Latn': 'Romantik', 'uz-Cyrl': 'Романтик', ru: 'Романтика', en: 'Romantic' },
    pick: (n) => n % 3 === 1,
  },
  {
    id: 'f0000000-0000-4000-8000-000000000003',
    colors: ['#0ea5e9', '#082f49'],
    name: { 'uz-Latn': 'Xotirjam', 'uz-Cyrl': 'Хотиржам', ru: 'Спокойное', en: 'Chill' },
    pick: (n) => n % 3 === 2,
  },
  {
    id: 'f0000000-0000-4000-8000-000000000004',
    colors: ['#ef4444', '#450a0a'],
    name: { 'uz-Latn': 'Energiya', 'uz-Cyrl': 'Энергия', ru: 'Энергия', en: 'Energy' },
    pick: (n) => n % 2 === 0,
  },
  {
    id: 'f0000000-0000-4000-8000-000000000005',
    colors: ['#a855f7', '#3b0764'],
    name: { 'uz-Latn': 'Gʻamgin', 'uz-Cyrl': 'Ғамгин', ru: 'Грустное', en: 'Sad' },
    pick: (n) => n % 4 === 1,
  },
  {
    id: 'f0000000-0000-4000-8000-000000000006',
    colors: ['#22c55e', '#052e16'],
    name: { 'uz-Latn': 'Toʻy', 'uz-Cyrl': 'Тўй', ru: 'Свадьба', en: 'Wedding' },
    pick: (n) => n % 5 === 0,
  },
];
const DISCOVER_TITLE: Record<Locale, string> = {
  'uz-Latn': 'Haftalik kashfiyot',
  'uz-Cyrl': 'Ҳафталик кашфиёт',
  ru: 'Открытия недели',
  en: 'Discover Weekly',
};
const DISCOVER_DESC: Record<Locale, string> = {
  'uz-Latn': 'Har dushanba yangilanadi — siz uchun tanlangan yangi qoʻshiqlar',
  'uz-Cyrl': 'Ҳар душанба янгиланади — сиз учун танланган янги қўшиқлар',
  ru: 'Обновляется каждый понедельник — новые треки специально для вас',
  en: 'Updated every Monday — fresh tracks picked for you',
};

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const commentId = (n: number) => `90000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const nOf = (id: string) => Number(id.slice(-12));
const tokenFor = (playlistId: string) => `tok${playlistId.replace(/-/g, '')}`;

function seedComments(): MockComment[] {
  const out: MockComment[] = [];
  let i = 1;
  const bodies = [
    'Bu qoʻshiqni har kuni tinglayman 🔥',
    'Klip ham chiqsa zoʻr boʻlardi',
    'Ovozi juda yoqimli, rahmat!',
    'Toʻyimizda shu qoʻshiq yangragan edi ❤️',
  ];
  for (const tr of TRACKS.slice(0, 12)) {
    const tid = ids.track(tr.n);
    const root: MockComment = {
      id: commentId(i++),
      trackId: tid,
      userId: ids.user(DEMO_USERS[tr.n % 5]!.n),
      displayName: DEMO_USERS[tr.n % 5]!.name,
      body: bodies[tr.n % 4]!,
      parentId: null,
      rootId: null,
      createdAt: hoursAgo(5 + tr.n),
      likeCount: (tr.n * 7) % 23,
      timestampMs: tr.n % 2 ? 42_000 : null,
      status: 'published',
    };
    out.push(root);
    out.push({
      ...root,
      id: commentId(i++),
      userId: ids.user(DEMO_USERS[(tr.n + 1) % 5]!.n),
      displayName: DEMO_USERS[(tr.n + 1) % 5]!.name,
      body: bodies[(tr.n + 2) % 4]!,
      createdAt: hoursAgo(2 + tr.n),
      likeCount: tr.n % 5,
      timestampMs: null,
    });
    out.push({
      id: commentId(i++),
      trackId: tid,
      userId: `artist-${tr.artists[0]}`,
      displayName: ARTISTS.find((a) => a.n === tr.artists[0])!.name,
      body: 'Rahmat, azizlar! 🙏',
      parentId: root.id,
      rootId: root.id,
      createdAt: hoursAgo(1 + tr.n / 2),
      likeCount: 12,
      timestampMs: null,
      status: 'published',
      artistN: tr.artists[0],
    });
  }
  return out;
}

const emptySocial = (): SocialDb => ({
  comments: seedComments(),
  likedComments: [],
  followedPlaylists: [ids.playlist(102)],
  followedUsers: [ids.user(201)],
  shortLinks: {},
  rotatedTokens: {},
  commentTimes: [],
});

function load(): SocialDb {
  if (typeof localStorage === 'undefined') return emptySocial();
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...emptySocial(), ...(JSON.parse(raw) as Partial<SocialDb>) } : emptySocial();
  } catch {
    return emptySocial();
  }
}

export function createMockSocialApi(ctx: MockSocialCtx): {
  api: SocialApi;
  followedPlaylistIds(): string[];
  shareTokenOf(playlistId: string): string;
} {
  const db = load();
  const save = () => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db));
  };
  const viewerId = () => ctx.user()?.id;
  const notFound = (what: string): never => ctx.fail(404, 'NOT_FOUND', `${what} not found`);

  const replyCount = (id: string) =>
    db.comments.filter((c) => c.rootId === id && visible(c)).length;
  const visible = (c: MockComment) => c.status === 'published' || c.userId === viewerId();
  const toView = (c: MockComment): CommentView => ({
    id: c.id,
    body: c.body,
    timestampMs: c.timestampMs,
    parentId: c.parentId,
    rootId: c.rootId,
    user: {
      id: c.userId.startsWith('artist-') ? ids.user(900) : c.userId,
      displayName: c.displayName,
      avatarUrl: null,
    },
    isArtistReply: c.artistN !== undefined,
    artist: c.artistN !== undefined ? ctx.artistSummary(c.artistN) : null,
    likeCount: c.likeCount + (db.likedComments.includes(c.id) ? 1 : 0),
    replyCount: replyCount(c.id),
    liked: db.likedComments.includes(c.id),
    isOwn: c.userId === viewerId(),
    isPinned: false,
    status: c.status,
    createdAt: c.createdAt,
    editedAt: null,
  });
  const page = (rows: MockComment[], cursor?: string | null, size = 20) => {
    const start = cursor ? Number(cursor) : 0;
    const slice = rows.slice(start, start + size);
    return {
      items: slice.map(toView),
      nextCursor: start + size < rows.length ? String(start + size) : null,
    };
  };
  const findComment = (id: string) =>
    db.comments.find((c) => c.id === id && visible(c)) ?? notFound('Comment');

  const trackNs = () => TRACKS.map((t) => t.n);
  const shuffle = <T>(xs: T[], seed: number) =>
    xs
      .map((x, i) => ({ x, k: Math.sin(seed * 9301 + i * 49297) }))
      .sort((a, b) => a.k - b.k)
      .map((p) => p.x);

  const radioSessions = new Map<
    string,
    {
      seedType: 'track' | 'artist' | 'album';
      seedId: string;
      title: string;
      pool: number[];
      pos: number;
    }
  >();
  const radioBatch = (sid: string) => {
    const s = radioSessions.get(sid) ?? notFound('Radio session');
    const take: number[] = [];
    for (let i = 0; i < 10; i++) take.push(s.pool[(s.pos + i) % s.pool.length]!);
    s.pos += 10;
    return {
      sessionId: sid,
      seed: { type: s.seedType, id: s.seedId, title: s.title },
      tracks: take.map(ctx.trackSummary),
    };
  };

  const demoUser = (id: string) => DEMO_USERS.find((u) => ids.user(u.n) === id);
  const summaryOf = (id: string): PublicUserSummary | null => {
    const d = demoUser(id);
    if (d) return { id, displayName: d.name, avatarUrl: null, username: mockUsernameOf(id) };
    const me = ctx.user();
    return me && me.id === id
      ? { id, displayName: me.displayName, avatarUrl: me.avatarUrl, username: me.username ?? null }
      : null;
  };
  const demoPlaylists = (userN: number): ClientPlaylistSummary[] =>
    COLLECTIONS.filter((_, i) => (i + userN) % 2 === 0).map((c) => ({
      ...ctx.collectionSummary(c),
      id: ids.playlist(c.n),
      owner: { id: ids.user(userN), displayName: DEMO_USERS.find((u) => u.n === userN)!.name },
      editorial: false,
      followed: db.followedPlaylists.includes(ids.playlist(c.n)),
    }));

  const shareTokenOf = (playlistId: string) => db.rotatedTokens[playlistId] ?? tokenFor(playlistId);

  const api: SocialApi = {
    comments: {
      list: (trackId, cursor) =>
        ctx.delay(() =>
          page(
            db.comments
              .filter((c) => c.trackId === trackId && !c.parentId && visible(c))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
            cursor,
          ),
        ),
      replies: (id, cursor) =>
        ctx.delay(() =>
          page(
            db.comments
              .filter((c) => c.rootId === id && visible(c))
              .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
            cursor,
          ),
        ),
      create: (trackId, input) =>
        ctx.delay(() => {
          const me = ctx.requireUser();
          const now = Date.now();
          db.commentTimes = db.commentTimes.filter((ts) => now - ts < 3600_000);
          if (db.commentTimes.length >= COMMENT_LIMIT_PER_HOUR)
            ctx.fail(429, 'COMMENT_RATE_LIMIT', 'Too many comments');
          const parent = input.parentId ? findComment(input.parentId) : null;
          const lower = input.body.toLowerCase();
          const c: MockComment = {
            id: commentId(1000 + db.comments.length + Math.floor(Math.random() * 1e6)),
            trackId,
            userId: me.id,
            displayName: me.displayName,
            body: input.body.trim(),
            parentId: parent?.id ?? null,
            rootId: parent ? (parent.rootId ?? parent.id) : null,
            createdAt: new Date().toISOString(),
            likeCount: 0,
            timestampMs: input.timestampMs ?? null,
            // So'kinish filtri → oldindan moderatsiya (`pending`, faqat muallifga ko'rinadi).
            status: BLOCKED.some((w) => lower.includes(w)) ? 'pending' : 'published',
          };
          db.commentTimes.push(now);
          db.comments.push(c);
          save();
          return toView(c);
        }),
      remove: (id) =>
        ctx.delay(() => {
          const me = ctx.requireUser();
          const c =
            db.comments.find((x) => x.id === id && x.userId === me.id) ?? notFound('Comment');
          db.comments = db.comments.filter((x) => x.id !== c.id && x.rootId !== c.id);
          save();
        }),
      like: (id, on) =>
        ctx.delay(() => {
          ctx.requireUser();
          const c = findComment(id);
          db.likedComments = db.likedComments.filter((x) => x !== id);
          if (on) db.likedComments.push(id);
          save();
          return { active: on, count: c.likeCount + (on ? 1 : 0) };
        }),
      report: (id) =>
        ctx.delay(() => {
          ctx.requireUser();
          findComment(id);
        }),
    },
    recommendations: () =>
      ctx.delay(() => {
        const personalized = ctx.requireUser().preferences?.personalizedRecommendations !== false;
        const liked = new Set(ctx.liked());
        const forYou = shuffle(trackNs(), 7)
          .filter((n) => !liked.has(ids.track(n)))
          .slice(0, 12)
          .map(ctx.trackSummary);
        const seeds = ctx.liked().slice(0, 2).map(nOf);
        const becauseYouListened = seeds.map((s) => {
          const g = TRACKS.find((t) => t.n === s)!.genre;
          return {
            seed: ctx.trackSummary(s),
            tracks: TRACKS.filter((t) => t.genre === g && t.n !== s)
              .slice(0, 8)
              .map((t) => ctx.trackSummary(t.n)),
          };
        });
        const followed = new Set(ctx.following().map(nOf));
        const newFromFollowed = ALBUMS.filter((a) => followed.has(a.artist))
          .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate))
          .map((a) => ctx.albumSummary(a.n));
        return {
          personalized,
          forYou: personalized ? forYou : [],
          becauseYouListened: personalized ? becauseYouListened : [],
          newFromFollowed,
        };
      }),
    discoverWeekly: () =>
      ctx.delay((): ClientPlaylistDetail => {
        const me = ctx.requireUser();
        const ns = shuffle(trackNs(), 31).slice(0, 15);
        return {
          id: ids.playlist(900),
          title: DISCOVER_TITLE[ctx.locale()],
          description: DISCOVER_DESC[ctx.locale()],
          coverUrl: mockCover(ids.playlist(900)),
          owner: { id: me.id, displayName: 'ZoʻrNavo' },
          trackCount: ns.length,
          isPublic: false,
          editorial: true,
          tracks: ns.map(ctx.trackSummary),
          totalDurationSec: ns.reduce((s, n) => s + TRACKS.find((t) => t.n === n)!.durationSec, 0),
        };
      }),
    startRadio: (seedType, seedId) =>
      ctx.delay(() => {
        ctx.requireUser();
        const n = nOf(seedId);
        let title: string;
        let pool: number[];
        if (seedType === 'track') {
          const tr = TRACKS.find((t) => t.n === n) ?? notFound('Track');
          title = tr.title;
          pool = [
            n,
            ...shuffle(
              TRACKS.filter((t) => t.n !== n).map((t) => t.n),
              n,
            ),
          ];
        } else if (seedType === 'album') {
          const al = ALBUMS.find((x) => x.n === n) ?? notFound('Album');
          title = al.title;
          const own = TRACKS.filter((t) => t.album === n || t.artists.includes(al.artist)).map(
            (t) => t.n,
          );
          pool = [
            ...own,
            ...shuffle(
              TRACKS.filter((t) => !own.includes(t.n)).map((t) => t.n),
              n,
            ),
          ];
        } else {
          const a = ARTISTS.find((x) => x.n === n) ?? notFound('Artist');
          title = a.name;
          const own = TRACKS.filter((t) => t.artists.includes(n)).map((t) => t.n);
          pool = [
            ...own,
            ...shuffle(
              TRACKS.filter((t) => !own.includes(t.n)).map((t) => t.n),
              n,
            ),
          ];
        }
        const sid = `mock-radio-${seedType}-${n}-${Date.now().toString(36)}`;
        radioSessions.set(sid, { seedType, seedId, title, pool, pos: 0 });
        return radioBatch(sid);
      }),
    radioNext: (sid) => ctx.delay(() => (ctx.requireUser(), radioBatch(sid))),
    moods: () =>
      ctx.delay((): ClientGenre[] =>
        MOODS.map((m) => ({ id: m.id, slug: m.id, name: m.name[ctx.locale()], colors: m.colors })),
      ),
    mood: (id) =>
      ctx.delay(() => {
        const m = MOODS.find((x) => x.id === id) ?? notFound('Mood');
        return {
          id: m.id,
          slug: m.id,
          name: m.name[ctx.locale()],
          colors: m.colors,
          tracks: TRACKS.filter((t) => m.pick(t.n)).map((t) => ctx.trackSummary(t.n)),
          playlists: COLLECTIONS.filter((c) => c.tracks.some(m.pick)).map(ctx.collectionSummary),
        };
      }),
    saveAlbum: (albumId, on) =>
      ctx.delay(() => {
        ctx.requireUser();
        if (!ALBUMS.some((a) => ids.album(a.n) === albumId)) notFound('Album');
        const rest = ctx.savedAlbums().filter((x) => x !== albumId);
        ctx.setSavedAlbums(on ? [albumId, ...rest] : rest);
      }),
    followPlaylist: (playlistId, on) =>
      ctx.delay(() => {
        ctx.requireUser();
        if (ctx.myPlaylists().some((p) => p.summary.id === playlistId))
          ctx.fail(400, 'CANNOT_FOLLOW_OWN', 'Own playlist');
        db.followedPlaylists = db.followedPlaylists.filter((x) => x !== playlistId);
        if (on) db.followedPlaylists.unshift(playlistId);
        save();
      }),
    sharedPlaylist: (token) =>
      ctx.delay((): ClientPlaylistDetail => {
        if (!SHARE_TOKEN_RE.test(token)) notFound('Playlist');
        const mine =
          ctx.myPlaylists().find((p) => shareTokenOf(p.summary.id) === token) ??
          notFound('Playlist');
        return {
          ...mine.summary,
          isOwner: false,
          shareToken: null,
          tracks: mine.trackNs.map(ctx.trackSummary),
          totalDurationSec: mine.trackNs.reduce(
            (s, n) => s + TRACKS.find((t) => t.n === n)!.durationSec,
            0,
          ),
        };
      }),
    rotateShareToken: (playlistId) =>
      ctx.delay(() => {
        ctx.requireUser();
        const mine =
          ctx.myPlaylists().find((p) => p.summary.id === playlistId) ?? notFound('Playlist');
        db.rotatedTokens[playlistId] =
          `tok${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
            .slice(0, 24)
            .padEnd(20, 'x');
        save();
        return { ...mine.summary, shareToken: db.rotatedTokens[playlistId]! };
      }),
    user: (userId) =>
      ctx.delay(() => {
        const s = summaryOf(userId) ?? notFound('User');
        const d = demoUser(userId);
        const self = viewerId() === userId;
        return {
          ...s,
          followerCount: (d ? d.n * 3 - 590 : 0) + (db.followedUsers.includes(userId) ? 1 : 0),
          followingCount: self ? db.followedUsers.length : d ? d.n % 7 : 0,
          publicPlaylistCount: d
            ? demoPlaylists(d.n).length
            : ctx.myPlaylists().filter((p) => p.summary.isPublic).length,
          isFollowing: db.followedUsers.includes(userId),
          isSelf: self,
          memberSince: '2026-03',
        };
      }),
    userPlaylists: (userId) =>
      ctx.delay(() => {
        const d = demoUser(userId);
        if (d) return demoPlaylists(d.n);
        if (viewerId() === userId)
          return ctx
            .myPlaylists()
            .filter((p) => p.summary.isPublic)
            .map((p) => p.summary);
        return notFound('User');
      }),
    followUser: (userId, on) =>
      ctx.delay(() => {
        const me = ctx.requireUser();
        if (me.id === userId) ctx.fail(400, 'CANNOT_FOLLOW_SELF', 'Cannot follow yourself');
        const d = demoUser(userId) ?? notFound('User');
        db.followedUsers = db.followedUsers.filter((x) => x !== userId);
        if (on) db.followedUsers.unshift(userId);
        save();
        return { active: on, count: d.n * 3 - 590 + (on ? 1 : 0) };
      }),
    followedUsers: () =>
      ctx.delay(() => {
        ctx.requireUser();
        return db.followedUsers.flatMap((id) => {
          const s = summaryOf(id);
          return s ? [s] : [];
        });
      }),
    createShare: (type, id) =>
      ctx.delay(() => {
        ctx.requireUser();
        const code = `m${Math.abs(Array.from(`${type}:${id}`).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7)).toString(36)}`;
        db.shortLinks[code] = { type, id };
        save();
        const origin = typeof location !== 'undefined' ? location.origin : 'https://zornavo.com';
        return {
          shortCode: code,
          url: `${origin}/s/${code}`,
          meta: {
            type,
            id,
            title: type,
            subtitle: null,
            description: null,
            imageUrl: null,
            url: `${origin}/${type}/${id}`,
            explicit: false,
            durationSec: null,
            artists: [],
          },
        };
      }),
    resolveShortLink: (code) =>
      ctx.delay(() => {
        const t = db.shortLinks[code] ?? notFound('Link');
        const origin = typeof location !== 'undefined' ? location.origin : 'https://zornavo.com';
        return {
          targetType: t.type,
          targetId: t.id,
          path: `/${t.type}/${t.id}`,
          url: `${origin}/${t.type}/${t.id}`,
        };
      }),
  };

  return { api, followedPlaylistIds: () => [...db.followedPlaylists], shareTokenOf };
}
