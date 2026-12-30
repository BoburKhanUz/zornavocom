import type {
  AlbumSummary,
  ClientPlaylistSummary,
  CommentView,
  TrackSummary,
  UserMe,
} from '@zornavo/shared';
import type { TransportResponse } from '../client';
import { ALBUMS, ARTISTS, COLLECTIONS, GENRES, TRACKS, mockId } from './data';

/**
 * Mock server: ijtimoiy qatlam va kashfiyot marshrutlari (API xatti-harakatini taqlid qiladi):
 * pending izoh faqat muallifga, o'z izohini o'chirish, soatlik izoh limiti, o'ziga obuna taqiqlangan,
 * radio sessiyasi bo'yicha cheksiz to'plamlar, havola tokeni bilan ulashilgan pleylist.
 */
export interface SocialMockCtx {
  method: string;
  route: string;
  parts: string[];
  id: string;
  body: Record<string, unknown>;
  userId: string | null;
  now: () => number;
  user(id: string): UserMe | undefined;
  liked(userId: string): Set<string>;
  followedArtists(userId: string): Set<string>;
  /** Shaxsiy tavsiyalar yoqiqmi. */
  personalRecs(userId: string): boolean;
  withLiked(userId: string | null): (t: TrackSummary) => TrackSummary;
}

interface MockComment {
  id: string;
  trackId: string;
  userId: string;
  displayName: string;
  body: string;
  rootId: string | null;
  createdAt: number;
  likeCount: number;
  status: 'published' | 'pending';
  artistIdx?: number;
}

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string) =>
  json(statusCode, { statusCode, code, message });
const unauthorized = () => error(401, 'TOKEN_EXPIRED', 'Unauthorized');

export const DEMO_USERS = [
  { id: mockId('b9', 1), name: 'Dilnoza' },
  { id: mockId('b9', 2), name: 'Jasur' },
  { id: mockId('b9', 3), name: 'Malika' },
];
export const MOODS = [
  {
    id: mockId('a5', 1),
    slug: 'happy',
    name: 'Quvnoq',
    colors: ['#f59e0b', '#7c2d12'] as [string, string],
  },
  {
    id: mockId('a5', 2),
    slug: 'romantic',
    name: 'Romantik',
    colors: ['#6366f1', '#1e1b4b'] as [string, string],
  },
  {
    id: mockId('a5', 3),
    slug: 'chill',
    name: 'Xotirjam',
    colors: ['#0ea5e9', '#082f49'] as [string, string],
  },
  {
    id: mockId('a5', 4),
    slug: 'energy',
    name: 'Energiya',
    colors: ['#ef4444', '#450a0a'] as [string, string],
  },
];
const BLOCKED = ['spam', 'reklama'];
const COMMENT_LIMIT_PER_HOUR = 20;

export function createSocialMock() {
  let seq = 0;
  const comments: MockComment[] = TRACKS.slice(0, 8).flatMap((t, i) => {
    const root: MockComment = {
      id: mockId('c9', ++seq),
      trackId: t.id,
      userId: DEMO_USERS[i % 3]!.id,
      displayName: DEMO_USERS[i % 3]!.name,
      body: [
        'Bu qoʻshiqni har kuni tinglayman 🔥',
        'Ovozi juda yoqimli, rahmat!',
        'Toʻyimizda shu qoʻshiq yangragan edi ❤️',
      ][i % 3]!,
      rootId: null,
      createdAt: Date.now() - (i + 3) * 3600_000,
      likeCount: (i * 7) % 19,
      status: 'published',
    };
    const reply: MockComment = {
      ...root,
      id: mockId('c9', ++seq),
      userId: `artist-${i}`,
      displayName: t.artists[0]?.name ?? 'Artist',
      body: 'Rahmat, azizlar! 🙏',
      rootId: root.id,
      createdAt: root.createdAt + 1800_000,
      likeCount: 9,
      artistIdx: i,
    };
    return [root, reply];
  });
  const commentLikes = new Map<string, Set<string>>();
  const commentTimes = new Map<string, number[]>();
  const savedAlbums = new Map<string, string[]>();
  const followedPlaylists = new Map<string, string[]>();
  const followedUsers = new Map<string, string[]>();
  const radios = new Map<
    string,
    {
      pool: string[];
      pos: number;
      seed: { type: 'track' | 'artist' | 'album'; id: string; title: string };
    }
  >();
  const shortLinks = new Map<
    string,
    { type: 'track' | 'album' | 'artist' | 'playlist'; id: string }
  >();

  const visible = (c: MockComment, viewer: string | null) =>
    c.status === 'published' || c.userId === viewer;
  const toView = (c: MockComment, viewer: string | null): CommentView => {
    const likedBy = commentLikes.get(c.id) ?? new Set<string>();
    const artist = c.artistIdx !== undefined ? (TRACKS[c.artistIdx]?.artists[0] ?? null) : null;
    return {
      id: c.id,
      body: c.body,
      timestampMs: null,
      parentId: c.rootId,
      rootId: c.rootId,
      user: {
        id: c.userId.startsWith('artist-') ? mockId('b9', 99) : c.userId,
        displayName: c.displayName,
        avatarUrl: null,
      },
      isArtistReply: Boolean(artist),
      artist,
      likeCount: c.likeCount + likedBy.size,
      replyCount: comments.filter((x) => x.rootId === c.id && visible(x, viewer)).length,
      liked: viewer ? likedBy.has(viewer) : false,
      isOwn: c.userId === viewer,
      isPinned: false,
      status: c.status,
      createdAt: new Date(c.createdAt).toISOString(),
      editedAt: null,
    };
  };
  const page = (rows: MockComment[], viewer: string | null) =>
    json(200, { items: rows.map((c) => toView(c, viewer)), nextCursor: null });

  const collectionSummary = (
    c: (typeof COLLECTIONS)[number],
    viewer: string | null,
  ): ClientPlaylistSummary => {
    const { trackIds: _t, ...rest } = c;
    return {
      ...rest,
      followed: viewer ? (followedPlaylists.get(viewer) ?? []).includes(c.id) : false,
    };
  };
  const shuffle = <T>(xs: T[], seed: number) =>
    xs
      .map((x, i) => ({ x, k: Math.sin(seed * 9301 + i * 49297) }))
      .sort((a, b) => a.k - b.k)
      .map((p) => p.x);
  const radioBatch = (sid: string, ctx: SocialMockCtx) => {
    const r = radios.get(sid);
    if (!r) return error(404, 'RADIO_NOT_FOUND', 'Radio session not found');
    const take = Array.from({ length: 10 }, (_, i) => r.pool[(r.pos + i) % r.pool.length]!);
    r.pos += 10;
    const mark = ctx.withLiked(ctx.userId);
    return json(200, {
      sessionId: sid,
      seed: r.seed,
      tracks: take.map((tid) => mark(TRACKS.find((t) => t.id === tid)!)),
    });
  };
  const demoPlaylists = (userIdx: number) =>
    COLLECTIONS.filter((_, i) => (i + userIdx) % 2 === 0).map((c) => ({
      ...collectionSummary(c, null),
      owner: { id: DEMO_USERS[userIdx]!.id, displayName: DEMO_USERS[userIdx]!.name },
      editorial: false,
    }));
  const userSummary = (id: string, ctx: SocialMockCtx) => {
    const d = DEMO_USERS.find((u) => u.id === id);
    // W35: demo foydalanuvchi nomi — ismining kichik harfi (mock usernameRoutes bilan mos).
    if (d) return { id, displayName: d.name, avatarUrl: null, username: d.name.toLowerCase() };
    const u = ctx.user(id);
    return u
      ? { id, displayName: u.displayName, avatarUrl: u.avatarUrl, username: u.username ?? null }
      : null;
  };

  function handle(ctx: SocialMockCtx): TransportResponse | null {
    const { route, parts, id, body, userId } = ctx;
    switch (route) {
      case 'GET /tracks/:id/comments':
        return page(
          comments
            .filter((c) => c.trackId === id && !c.rootId && visible(c, userId))
            .sort((a, b) => b.createdAt - a.createdAt),
          userId,
        );
      case 'GET /comments/:id/replies':
        return page(
          comments
            .filter((c) => c.rootId === id && visible(c, userId))
            .sort((a, b) => a.createdAt - b.createdAt),
          userId,
        );
      case 'POST /tracks/:id/comments': {
        if (!userId) return unauthorized();
        const text = String(body.body ?? '').trim();
        if (!text || text.length > 2000) return error(400, 'VALIDATION_ERROR', 'Invalid body');
        const times = (commentTimes.get(userId) ?? []).filter((ts) => ctx.now() - ts < 3600_000);
        if (times.length >= COMMENT_LIMIT_PER_HOUR)
          return error(429, 'COMMENT_RATE_LIMIT', 'Too many comments');
        const parent =
          typeof body.parentId === 'string'
            ? comments.find((c) => c.id === body.parentId && visible(c, userId))
            : undefined;
        if (body.parentId && !parent) return error(404, 'NOT_FOUND', 'Parent not found');
        const c: MockComment = {
          id: mockId('c9', ++seq + 1000),
          trackId: id,
          userId,
          displayName: ctx.user(userId)?.displayName ?? '',
          body: text,
          rootId: parent ? (parent.rootId ?? parent.id) : null,
          createdAt: ctx.now(),
          likeCount: 0,
          status: BLOCKED.some((w) => text.toLowerCase().includes(w)) ? 'pending' : 'published',
        };
        comments.push(c);
        commentTimes.set(userId, [...times, ctx.now()]);
        return json(201, toView(c, userId));
      }
      case 'DELETE /comments/:id': {
        if (!userId) return unauthorized();
        const c = comments.find((x) => x.id === id && x.userId === userId);
        if (!c) return error(404, 'NOT_FOUND', 'Comment not found');
        for (let i = comments.length - 1; i >= 0; i--)
          if (comments[i]!.id === id || comments[i]!.rootId === id) comments.splice(i, 1);
        return json(200, { deleted: true });
      }
      case 'PUT /comments/:id/like':
      case 'DELETE /comments/:id/like': {
        if (!userId) return unauthorized();
        const c = comments.find((x) => x.id === id && visible(x, userId));
        if (!c) return error(404, 'NOT_FOUND', 'Comment not found');
        const set = commentLikes.get(id) ?? new Set<string>();
        if (ctx.method === 'PUT') set.add(userId);
        else set.delete(userId);
        commentLikes.set(id, set);
        return json(200, { active: ctx.method === 'PUT', count: c.likeCount + set.size });
      }
      case 'POST /comments/:id/report':
        if (!userId) return unauthorized();
        return comments.some((x) => x.id === id)
          ? json(201, { reported: true })
          : error(404, 'NOT_FOUND', 'Comment not found');
      case 'GET /me/recommendations': {
        if (!userId) return unauthorized();
        const mark = ctx.withLiked(userId);
        const liked = ctx.liked(userId);
        const followed = ctx.followedArtists(userId);
        const personalized = ctx.personalRecs(userId);
        const seed = personalized ? TRACKS.find((t) => liked.has(t.id)) : undefined;
        return json(200, {
          personalized,
          forYou: shuffle(personalized ? TRACKS.filter((t) => !liked.has(t.id)) : [], 7)
            .slice(0, 10)
            .map(mark),
          becauseYouListened: seed
            ? [
                {
                  seed: mark(seed),
                  tracks: shuffle(
                    TRACKS.filter((t) => t.id !== seed.id),
                    3,
                  )
                    .slice(0, 6)
                    .map(mark),
                },
              ]
            : [],
          newFromFollowed: ALBUMS.filter((a) => a.artists.some((x) => followed.has(x.id))),
        });
      }
      case 'GET /me/discover-weekly': {
        if (!userId) return unauthorized();
        const tracks = shuffle(TRACKS, 31).slice(0, 12).map(ctx.withLiked(userId));
        return json(200, {
          id: mockId('a4', 900),
          title: 'Haftalik kashfiyot',
          description: 'Har dushanba yangilanadi — siz uchun tanlangan yangi qoʻshiqlar',
          coverUrl: COLLECTIONS[2]?.coverUrl ?? null,
          owner: { id: userId, displayName: 'ZoʻrNavo' },
          trackCount: tracks.length,
          isPublic: false,
          editorial: true,
          tracks,
          totalDurationSec: tracks.reduce((s, t) => s + t.durationSec, 0),
        });
      }
      case 'POST /radio': {
        if (!userId) return unauthorized();
        const seedType =
          body.seedType === 'artist' ? 'artist' : body.seedType === 'album' ? 'album' : 'track';
        const seedId = String(body.seedId ?? '');
        const seedTrack = seedType === 'track' ? TRACKS.find((t) => t.id === seedId) : undefined;
        const seedArtist = seedType === 'artist' ? ARTISTS.find((a) => a.id === seedId) : undefined;
        const seedAlbum = seedType === 'album' ? ALBUMS.find((a) => a.id === seedId) : undefined;
        if (!seedTrack && !seedArtist && !seedAlbum)
          return error(
            404,
            seedType === 'album' ? 'ALBUM_NOT_FOUND' : 'NOT_FOUND',
            'Seed not found',
          );
        const artistIds = seedArtist
          ? [seedArtist.id]
          : seedAlbum
            ? seedAlbum.artists.map((a) => a.id)
            : [];
        const own = seedTrack
          ? [seedTrack.id]
          : TRACKS.filter(
              (t) =>
                t.album?.id === seedAlbum?.id || t.artists.some((a) => artistIds.includes(a.id)),
            ).map((t) => t.id);
        const pool = [
          ...own,
          ...shuffle(
            TRACKS.filter((t) => !own.includes(t.id)).map((t) => t.id),
            seedId.length + radios.size,
          ),
        ];
        const sid = `mock-radio-${radios.size + 1}`;
        radios.set(sid, {
          pool,
          pos: 0,
          seed: {
            type: seedType,
            id: seedId,
            title: seedTrack?.title ?? seedArtist?.name ?? seedAlbum!.title,
          },
        });
        return radioBatch(sid, ctx);
      }
      case 'GET /moods':
        return json(200, MOODS);
      case 'GET /moods/:id': {
        const m = MOODS.find((x) => x.id === id);
        if (!m) return error(404, 'NOT_FOUND', 'Mood not found');
        const n = MOODS.indexOf(m);
        return json(200, {
          ...m,
          tracks: TRACKS.filter((_, i) => i % MOODS.length === n || i % 3 === n).map(
            ctx.withLiked(userId),
          ),
          playlists: COLLECTIONS.filter((_, i) => i % 2 === n % 2).map((c) =>
            collectionSummary(c, userId),
          ),
        });
      }
      case 'GET /me/albums':
        if (!userId) return unauthorized();
        return json(200, {
          items: (savedAlbums.get(userId) ?? [])
            .map((aid) => ALBUMS.find((a) => a.id === aid))
            .filter(Boolean) as AlbumSummary[],
          nextCursor: null,
        });
      case 'PUT /me/albums/:id':
      case 'DELETE /me/albums/:id': {
        if (!userId) return unauthorized();
        if (!ALBUMS.some((a) => a.id === id)) return error(404, 'NOT_FOUND', 'Album not found');
        const rest = (savedAlbums.get(userId) ?? []).filter((x) => x !== id);
        savedAlbums.set(userId, ctx.method === 'PUT' ? [id, ...rest] : rest);
        return json(200, { active: ctx.method === 'PUT', count: 0 });
      }
      case 'GET /me/following/playlists':
        if (!userId) return unauthorized();
        return json(200, {
          items: (followedPlaylists.get(userId) ?? []).flatMap((pid) =>
            COLLECTIONS.filter((c) => c.id === pid).map((c) => collectionSummary(c, userId)),
          ),
          nextCursor: null,
        });
      case 'PUT /me/following/playlists/:id':
      case 'DELETE /me/following/playlists/:id': {
        if (!userId) return unauthorized();
        if (!COLLECTIONS.some((c) => c.id === id))
          return error(404, 'NOT_FOUND', 'Playlist not found');
        const rest = (followedPlaylists.get(userId) ?? []).filter((x) => x !== id);
        followedPlaylists.set(userId, ctx.method === 'PUT' ? [id, ...rest] : rest);
        return json(200, { active: ctx.method === 'PUT', count: 0 });
      }
      case 'GET /users/:id': {
        const s = userSummary(id, ctx);
        if (!s) return error(404, 'USER_NOT_FOUND', 'User not found');
        const followers = [...followedUsers.values()].filter((l) => l.includes(id)).length;
        const demoIdx = DEMO_USERS.findIndex((u) => u.id === id);
        return json(200, {
          ...s,
          followerCount: followers + (demoIdx >= 0 ? 40 + demoIdx * 13 : 0),
          followingCount: (followedUsers.get(id) ?? []).length,
          publicPlaylistCount: demoIdx >= 0 ? demoPlaylists(demoIdx).length : 0,
          isFollowing: userId ? (followedUsers.get(userId) ?? []).includes(id) : false,
          isSelf: userId === id,
          memberSince: '2026-03',
        });
      }
      case 'GET /users/:id/playlists': {
        const demoIdx = DEMO_USERS.findIndex((u) => u.id === id);
        if (demoIdx < 0 && !ctx.user(id)) return error(404, 'USER_NOT_FOUND', 'User not found');
        return json(200, { items: demoIdx >= 0 ? demoPlaylists(demoIdx) : [], nextCursor: null });
      }
      case 'GET /me/following/users':
        if (!userId) return unauthorized();
        return json(200, {
          items: (followedUsers.get(userId) ?? []).map((u) => userSummary(u, ctx)).filter(Boolean),
          nextCursor: null,
        });
      case 'PUT /me/following/users/:id':
      case 'DELETE /me/following/users/:id': {
        if (!userId) return unauthorized();
        if (id === userId) return error(400, 'CANNOT_FOLLOW_SELF', 'Cannot follow yourself');
        if (!userSummary(id, ctx)) return error(404, 'USER_NOT_FOUND', 'User not found');
        const rest = (followedUsers.get(userId) ?? []).filter((x) => x !== id);
        followedUsers.set(userId, ctx.method === 'PUT' ? [id, ...rest] : rest);
        const count = [...followedUsers.values()].filter((l) => l.includes(id)).length;
        return json(200, { active: ctx.method === 'PUT', count });
      }
      case 'POST /shares': {
        if (!userId) return unauthorized();
        const type = String(body.targetType) as 'track' | 'album' | 'artist' | 'playlist';
        const targetId = String(body.targetId ?? '');
        const code = `m${(shortLinks.size + 1).toString(36)}${targetId.slice(-4)}`;
        shortLinks.set(code, { type, id: targetId });
        const url = `https://zornavo.com/${type}/${targetId}`;
        return json(201, {
          shortCode: code,
          url: `https://zornavo.com/s/${code}`,
          meta: {
            type,
            id: targetId,
            title: type,
            subtitle: null,
            description: null,
            imageUrl: null,
            url,
            explicit: false,
            durationSec: null,
            artists: [],
          },
        });
      }
      default:
        break;
    }
    // Yo'lda UUID bo'lmagan segmentlar: radio sessiyasi, ulashish tokeni, qisqa kod.
    if (ctx.method === 'GET' && parts[0] === 'radio' && parts[2] === 'next' && parts[1]) {
      if (!userId) return unauthorized();
      return radioBatch(parts[1], ctx);
    }
    if (ctx.method === 'GET' && parts[0] === 'playlists' && parts[1] === 'shared' && parts[2]) {
      const c = COLLECTIONS.find((x) => `tok${x.id.replace(/-/g, '')}` === parts[2]);
      if (!c) return error(404, 'NOT_FOUND', 'Playlist not found');
      const tracks = c.trackIds
        .map((tid) => TRACKS.find((t) => t.id === tid)!)
        .map(ctx.withLiked(userId));
      return json(200, {
        ...collectionSummary(c, userId),
        isPublic: false,
        editorial: false,
        tracks,
        totalDurationSec: tracks.reduce((s, t) => s + t.durationSec, 0),
      });
    }
    if (ctx.method === 'GET' && parts[0] === 's' && parts[1]) {
      const l = shortLinks.get(parts[1]);
      if (!l) return error(404, 'NOT_FOUND', 'Link not found');
      return json(200, {
        targetType: l.type,
        targetId: l.id,
        path: `/${l.type}/${l.id}`,
        url: `https://zornavo.com/${l.type}/${l.id}`,
      });
    }
    return null;
  }

  return { handle, genres: GENRES };
}
