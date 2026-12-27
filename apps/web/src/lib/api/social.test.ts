import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';

type Call = { url: string; method: string; body: unknown };

const comment = {
  id: '00000000-0000-4000-8000-000000000001',
  body: 'Salom',
  timestampMs: null,
  parentId: null,
  rootId: null,
  user: { id: '00000000-0000-4000-8000-000000000002', displayName: 'Ali', avatarUrl: null },
  isArtistReply: false,
  artist: null,
  likeCount: 0,
  replyCount: 0,
  liked: false,
  isOwn: true,
  isPinned: false,
  status: 'published',
  createdAt: '2026-12-01T10:00:00Z',
  editedAt: null,
};

describe("social HTTP klienti — yo'llar va metodlar (SOCIAL_ENDPOINTS)", () => {
  let calls: Call[];
  let reply: unknown;
  beforeEach(() => {
    calls = [];
    reply = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({
          url,
          method: init.method ?? 'GET',
          body: init.body ? JSON.parse(String(init.body)) : undefined,
        });
        return new Response(JSON.stringify(reply), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("izohlar: ro'yxat (kursor), yozish, layk, shikoyat, o'chirish", async () => {
    const s = createHttpApi('https://api.test').social;
    reply = { items: [comment], nextCursor: 'c2' };
    expect((await s.comments.list('t1', 'abc')).nextCursor).toBe('c2');
    reply = comment;
    await s.comments.create('t1', { body: 'Salom', parentId: comment.id });
    reply = { active: true, count: 1 };
    await s.comments.like(comment.id, true);
    await s.comments.like(comment.id, false);
    reply = { ok: true };
    await s.comments.report(comment.id, { reason: 'spam' });
    await s.comments.remove(comment.id);
    expect(calls.map((c) => `${c.method} ${c.url.replace('https://api.test', '')}`)).toEqual([
      'GET /tracks/t1/comments?cursor=abc',
      'POST /tracks/t1/comments',
      `PUT /comments/${comment.id}/like`,
      `DELETE /comments/${comment.id}/like`,
      `POST /comments/${comment.id}/report`,
      `DELETE /comments/${comment.id}`,
    ]);
    expect(calls[1]!.body).toEqual({ body: 'Salom', parentId: comment.id });
    expect(calls[4]!.body).toEqual({ reason: 'spam' });
  });

  it('radio, obunalar, ulashish', async () => {
    const s = createHttpApi('https://api.test').social;
    reply = { sessionId: 's1', seed: { type: 'track', id: comment.id, title: 'X' }, tracks: [] };
    await s.startRadio('track', comment.id);
    await s.radioNext('s1');
    reply = { active: true, count: 3 };
    await s.followUser(comment.user.id, true);
    await s.saveAlbum('a1', false);
    await s.followPlaylist('p1', true);
    expect(calls.map((c) => `${c.method} ${c.url.replace('https://api.test', '')}`)).toEqual([
      'POST /radio',
      'GET /radio/s1/next?limit=20',
      `PUT /me/following/users/${comment.user.id}`,
      'DELETE /me/albums/a1',
      'PUT /me/following/playlists/p1',
    ]);
    expect(calls[0]!.body).toEqual({ seedType: 'track', seedId: comment.id, limit: 20 });
  });
});

describe('mock social qatlami — API xatti-harakati', () => {
  beforeAll(() => vi.stubEnv('ZORNAVO_MOCKS_COMPILED', 'true'));
  afterAll(() => vi.unstubAllEnvs());
  beforeEach(() => localStorage.clear());

  const signedIn = async () => {
    const { createMockApi } = await import('./mock');
    const api = createMockApi({ latencyMs: 0 });
    await api.auth.verifyPhoneOtp({ phone: '+998901234567', code: '123456', displayName: 'Test' });
    return api;
  };

  it("pending izoh faqat muallifga; o'zinikini o'chirish; boshqanikini — 404", async () => {
    const api = await signedIn();
    const trackId = 'c0000000-0000-4000-8000-000000000001';
    const before = (await api.social.comments.list(trackId)).items.length;
    const ok = await api.social.comments.create(trackId, { body: 'Zoʻr!' });
    expect(ok).toMatchObject({ status: 'published', isOwn: true });
    const pending = await api.social.comments.create(trackId, { body: 'bu spam' });
    expect(pending.status).toBe('pending');
    expect((await api.social.comments.list(trackId)).items).toHaveLength(before + 2);
    await api.auth.logout();
    expect((await api.social.comments.list(trackId)).items.map((c) => c.id)).not.toContain(
      pending.id,
    );
    const again = await signedIn();
    const someone = (await again.social.comments.list(trackId)).items.find((c) => !c.isOwn)!;
    await expect(again.social.comments.remove(someone.id)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('soatlik izoh limiti — COMMENT_RATE_LIMIT', async () => {
    const api = await signedIn();
    const trackId = 'c0000000-0000-4000-8000-000000000002';
    for (let i = 0; i < 20; i++) await api.social.comments.create(trackId, { body: `#${i}` });
    await expect(api.social.comments.create(trackId, { body: 'yana' })).rejects.toMatchObject({
      code: 'COMMENT_RATE_LIMIT',
    });
  });

  it("o'ziga obuna — CANNOT_FOLLOW_SELF; demo foydalanuvchiga obuna va ro'yxat", async () => {
    const api = await signedIn();
    const me = await api.me();
    await expect(api.social.followUser(me.id, true)).rejects.toMatchObject({
      code: 'CANNOT_FOLLOW_SELF',
    });
    const demo = 'e0000000-0000-4000-8000-000000000203';
    expect((await api.social.followUser(demo, true)).active).toBe(true);
    expect((await api.social.followedUsers()).map((u) => u.id)).toContain(demo);
    expect((await api.social.user(demo)).isFollowing).toBe(true);
  });

  it("albom saqlash kutubxonada ko'rinadi; obuna bo'lingan pleylist /me/playlists da", async () => {
    const api = await signedIn();
    const albumId = 'b0000000-0000-4000-8000-000000000001';
    await api.social.saveAlbum(albumId, true);
    expect((await api.library.savedAlbums()).map((a) => a.id)).toContain(albumId);
    const collection = 'd0000000-0000-4000-8000-000000000101';
    await api.social.followPlaylist(collection, true);
    expect((await api.library.playlists()).find((p) => p.id === collection)?.followed).toBe(true);
    expect((await api.playlist(collection)).followed).toBe(true);
  });

  it("radio: cheksiz to'plamlar, havola orqali ulashilgan pleylist", async () => {
    const api = await signedIn();
    const first = await api.social.startRadio('artist', 'a0000000-0000-4000-8000-000000000001');
    expect(first.tracks.length).toBeGreaterThan(0);
    const next = await api.social.radioNext(first.sessionId);
    expect(next.tracks.length).toBeGreaterThan(0);
    const mine = (await api.library.playlists()).find((p) => p.isOwner && !p.isPublic)!;
    const shared = await api.social.sharedPlaylist(mine.shareToken!);
    expect(shared.id).toBe(mine.id);
    const rotated = await api.social.rotateShareToken(mine.id);
    await expect(api.social.sharedPlaylist(mine.shareToken!)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect((await api.social.sharedPlaylist(rotated.shareToken!)).id).toBe(mine.id);
  });
});
