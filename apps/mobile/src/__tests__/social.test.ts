import {
  SOCIAL_ENDPOINTS as EP,
  CLIENT_ENDPOINTS,
  clientGenreSchema,
  clientListOf,
  clientMoodDetailSchema,
  clientPlaylistDetailSchema,
  clientPlaylistSummarySchema,
  commentSchema,
  pagedCommentsSchema,
  publicUserProfileSchema,
  publicUserSummarySchema,
  radioBatchSchema,
  recommendationsSchema,
  shareLinkSchema,
  shortLinkResolveSchema,
  albumSummarySchema,
  toggleResultSchema,
} from '@zornavo/shared';
import { z } from 'zod';
import { createApiClient } from '@/api/client';
import { ALBUMS, ARTISTS, COLLECTIONS, TRACKS } from '@/api/mock/data';
import { DEMO_USERS, MOODS } from '@/api/mock/social';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { createRadio, useRadio, type RadioBatch } from '@/social/radio';
import { canonicalShareUrl } from '@/social/share';
import { SOCIAL_BUNDLES } from '@/social/i18n';

jest.mock('@/api', () => ({ client: {} }));
jest.mock('@/stores/auth', () => ({ useAuth: { getState: () => ({ status: 'guest' }) } }));

async function setup() {
  const server = createMockServer();
  const client = createApiClient({
    transport: server.transport,
    tokenStore: createMemoryTokenStore(),
  });
  const login = await client.post<{
    tokens: { accessToken: string; refreshToken: string; expiresIn: number };
  }>(
    CLIENT_ENDPOINTS.auth.emailLogin,
    { email: 'demo@zornavo.com', password: 'zornavo123' },
    { auth: 'none', schema: z.any() },
  );
  await client.setTokens(login.tokens);
  return client;
}

describe('ijtimoiy mock server ↔ @zornavo/shared kontrakti', () => {
  const T = TRACKS[0]!.id;

  it("izohlar: ro'yxat, yozish, pending faqat muallifga, javob, like, o'chirish, shikoyat", async () => {
    const c = await setup();
    const before = await c.get(EP.trackComments(T), {
      auth: 'optional',
      schema: pagedCommentsSchema,
    });
    expect(before.items.length).toBeGreaterThan(0);
    const mine = await c.post(
      EP.trackComments(T),
      { body: 'Zoʻr qoʻshiq!' },
      { auth: 'required', schema: commentSchema },
    );
    expect(mine).toMatchObject({ status: 'published', isOwn: true });
    const pending = await c.post(
      EP.trackComments(T),
      { body: 'bu spam havola' },
      { auth: 'required', schema: commentSchema },
    );
    expect(pending.status).toBe('pending');
    const anon = await c.get(EP.trackComments(T), { auth: 'none', schema: pagedCommentsSchema });
    expect(anon.items.some((x) => x.id === pending.id)).toBe(false);
    const own = await c.get(EP.trackComments(T), { auth: 'required', schema: pagedCommentsSchema });
    expect(own.items.some((x) => x.id === pending.id)).toBe(true);

    const reply = await c.post(
      EP.trackComments(T),
      { body: 'Rahmat', parentId: mine.id },
      { auth: 'required', schema: commentSchema },
    );
    expect(reply.rootId).toBe(mine.id);
    const replies = await c.get(EP.commentReplies(mine.id), {
      auth: 'optional',
      schema: pagedCommentsSchema,
    });
    expect(replies.items.map((x) => x.id)).toEqual([reply.id]);

    const liked = await c.request('PUT', EP.commentLike(before.items[0]!.id), {
      auth: 'required',
      schema: toggleResultSchema,
    });
    expect(liked.active).toBe(true);
    await c.post(
      EP.commentReport(before.items[0]!.id),
      { reason: 'spam' },
      { auth: 'required', schema: z.any() },
    );
    // boshqaning izohini o'chirib bo'lmaydi
    await expect(
      c.del(EP.comment(before.items[0]!.id), { auth: 'required', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await c.del(EP.comment(mine.id), { auth: 'required', schema: z.any() });
    const after = await c.get(EP.trackComments(T), {
      auth: 'required',
      schema: pagedCommentsSchema,
    });
    expect(after.items.some((x) => x.id === mine.id)).toBe(false);
  });

  it('izoh yozish kirishni talab qiladi va soatlik limitga ega', async () => {
    const c = await setup();
    await expect(
      c.post(EP.trackComments(T), { body: 'x' }, { auth: 'none', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 401 });
    for (let i = 0; i < 20; i++)
      await c.post(
        EP.trackComments(T),
        { body: `#${i}` },
        { auth: 'required', schema: commentSchema },
      );
    await expect(
      c.post(EP.trackComments(T), { body: 'ortiqcha' }, { auth: 'required', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 429, code: 'COMMENT_RATE_LIMIT' });
  });

  it('tavsiyalar, haftalik kashfiyot, kayfiyatlar, radio (cheksiz)', async () => {
    const c = await setup();
    const rec = await c.get(EP.recommendations, {
      auth: 'required',
      schema: recommendationsSchema,
    });
    expect(rec.forYou.length).toBeGreaterThan(0);
    expect(rec.newFromFollowed.length).toBeGreaterThan(0); // demo foydalanuvchi ARTISTS[0] ga obuna
    const dw = await c.get(EP.discoverWeekly, {
      auth: 'required',
      schema: clientPlaylistDetailSchema,
    });
    expect(dw.tracks.length).toBe(12);
    const moods = await c.get(EP.moods, {
      auth: 'optional',
      schema: clientListOf(clientGenreSchema),
    });
    expect(moods.map((m) => m.id)).toEqual(MOODS.map((m) => m.id));
    const mood = await c.get(EP.mood(moods[0]!.id), {
      auth: 'optional',
      schema: clientMoodDetailSchema,
    });
    expect(mood.tracks.length).toBeGreaterThan(0);

    const r = await c.post(
      EP.radio,
      { seedType: 'artist', seedId: ARTISTS[0]!.id, limit: 20 },
      { auth: 'required', schema: radioBatchSchema },
    );
    expect(r.seed.title).toBe(ARTISTS[0]!.name);
    const next = await c.get(EP.radioNext(r.sessionId), {
      auth: 'required',
      schema: radioBatchSchema,
    });
    expect(next.tracks.length).toBe(10);
    await expect(
      c.get(EP.radioNext('nope'), { auth: 'required', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('albom saqlash, pleylistga va foydalanuvchiga obuna, ommaviy profil', async () => {
    const c = await setup();
    const A = ALBUMS[1]!.id;
    await c.request('PUT', EP.savedAlbum(A), { auth: 'required', schema: toggleResultSchema });
    expect(
      (
        await c.get('/me/albums', { auth: 'required', schema: clientListOf(albumSummarySchema) })
      ).map((a) => a.id),
    ).toEqual([A]);
    await c.del(EP.savedAlbum(A), { auth: 'required', schema: toggleResultSchema });
    expect(
      await c.get('/me/albums', { auth: 'required', schema: clientListOf(albumSummarySchema) }),
    ).toEqual([]);

    const P = COLLECTIONS[0]!.id;
    await c.request('PUT', EP.followedPlaylist(P), {
      auth: 'required',
      schema: toggleResultSchema,
    });
    const fp = await c.get(EP.followedPlaylists, {
      auth: 'required',
      schema: clientListOf(clientPlaylistSummarySchema),
    });
    expect(fp[0]).toMatchObject({ id: P, followed: true });

    const U = DEMO_USERS[0]!.id;
    const profile = await c.get(EP.user(U), {
      auth: 'optional',
      schema: publicUserProfileSchema.strict(),
    });
    expect(profile).toMatchObject({ isFollowing: false, isSelf: false });
    const res = await c.request('PUT', EP.followedUser(U), {
      auth: 'required',
      schema: toggleResultSchema,
    });
    expect(res).toEqual({ active: true, count: 1 });
    expect(
      (await c.get(EP.user(U), { auth: 'optional', schema: publicUserProfileSchema })).isFollowing,
    ).toBe(true);
    expect(
      (
        await c.get(EP.followedUsers, {
          auth: 'required',
          schema: clientListOf(publicUserSummarySchema),
        })
      ).map((u) => u.id),
    ).toEqual([U]);
    expect(
      (
        await c.get(EP.userPlaylists(U), {
          auth: 'optional',
          schema: clientListOf(clientPlaylistSummarySchema),
        })
      ).length,
    ).toBeGreaterThan(0);
    const me = await c.get<{ id: string }>(CLIENT_ENDPOINTS.me, {
      auth: 'required',
      schema: z.any(),
    });
    await expect(
      c.request('PUT', EP.followedUser(me.id), { auth: 'required', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'CANNOT_FOLLOW_SELF' });
    await expect(
      c.get(EP.user('00000000-0000-4000-8000-00000000dead'), { auth: 'none', schema: z.any() }),
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('qisqa havola va token bilan ulashilgan pleylist', async () => {
    const c = await setup();
    const T2 = TRACKS[2]!.id;
    const link = await c.post(
      EP.shares,
      { targetType: 'track', targetId: T2, channel: 'native' },
      { auth: 'required', schema: shareLinkSchema },
    );
    const r = await c.get(EP.shortLink(link.shortCode), {
      auth: 'none',
      schema: shortLinkResolveSchema,
    });
    expect(r).toMatchObject({ targetType: 'track', targetId: T2, path: `/track/${T2}` });
    const P = COLLECTIONS[1]!;
    const shared = await c.get(EP.sharedPlaylist(`tok${P.id.replace(/-/g, '')}`), {
      auth: 'none',
      schema: clientPlaylistDetailSchema,
    });
    expect(shared.id).toBe(P.id);
    await expect(
      c.get(EP.sharedPlaylist('tokInvalidInvalidInvalid'), { auth: 'none', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('radio: cheksiz navbat', () => {
  const track = (n: number) => ({ ...TRACKS[n % TRACKS.length]!, id: `t${n}` });
  function harness() {
    const state = { source: null as string | null, index: -1, queue: [] as { id: string }[] };
    let calls = 0;
    const batch = (sid: string, from: number): RadioBatch => ({
      sessionId: sid,
      seed: { title: 'Seed' },
      tracks: Array.from({ length: 5 }, (_, i) => track(from + i)),
    });
    const radio = createRadio({
      start: async () => batch('s1', 0),
      next: async (sid) => {
        calls++;
        return batch(sid, 3 + calls * 5); // 3..7 ustma-ust: takrorlar tashlanadi
      },
      label: (t) => `radio:${t}`,
      player: {
        getState: () => state,
        playQueue: async (tracks, source) => {
          state.source = source;
          state.queue = tracks;
          state.index = 0;
        },
        append: async (tracks) => {
          state.queue = [...state.queue, ...tracks];
        },
      },
    });
    return { radio, state, calls: () => calls };
  }

  beforeEach(() =>
    useRadio.setState({ sessionId: null, source: null, fetching: false, seed: null }),
  );

  it("boshlaydi, oz qolganda davomini takrorlarsiz qo'shadi", async () => {
    const h = harness();
    expect(await h.radio.start('track', 'x')).toBe('Seed');
    expect(h.state.source).toBe('radio:Seed');
    await h.radio.topUp(); // 4 ta qolgan > LOW_WATER(3) — so'ralmaydi
    expect(h.calls()).toBe(0);
    h.state.index = 2;
    await h.radio.topUp();
    expect(h.calls()).toBe(1);
    const ids = h.state.queue.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(10);
  });

  it("bepul to'lqin: urug' saqlanadi; urug' trek ijroda bo'lsa — to'xtamaydi (continueWith)", async () => {
    const h = harness();
    await h.radio.start('album', 'b1');
    expect(useRadio.getState().seed).toEqual({ type: 'album', id: 'b1', title: 'Seed' });
    const continueWith = jest.fn(async () => undefined);
    const state = { source: 'Albom' as string | null, index: 0, queue: [{ id: 't0' }] };
    const r2 = createRadio({
      start: async () => ({
        sessionId: 's2',
        seed: { title: 'T0' },
        tracks: [track(0), track(1), track(2)],
      }),
      next: async () => ({ sessionId: 's2', seed: { title: 'T0' }, tracks: [] }),
      label: (t) => `wave:${t}`,
      player: {
        getState: () => state,
        playQueue: jest.fn(async () => undefined),
        append: async () => undefined,
        continueWith,
      },
    });
    await r2.start('track', 't0');
    expect(continueWith).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 't1' }), expect.objectContaining({ id: 't2' })],
      'wave:T0',
      'radio:s2',
    );
  });

  it("foydalanuvchi boshqa narsa qo'ysa — radio to'xtaydi", async () => {
    const h = harness();
    await h.radio.start('artist', 'x');
    h.state.source = 'Boshqa albom';
    h.state.index = 4;
    await h.radio.topUp();
    expect(h.calls()).toBe(0);
  });
});

describe('ulashish va tarjimalar', () => {
  it('kanonik havolalar', () => {
    expect(canonicalShareUrl('track', 'abc')).toBe('https://zornavo.com/track/abc');
    expect(canonicalShareUrl('user', 'u1')).toBe('https://zornavo.com/user/u1');
    expect(canonicalShareUrl('playlist', 'p1', 'Tok_En-123456789012')).toBe(
      'https://zornavo.com/playlist/shared/Tok_En-123456789012',
    );
  });

  it('`social` tarjimalari 4 tilda bir xil kalitlarga ega', () => {
    const keys = (o: object, p = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === 'object' && v
          ? keys(v, `${p}${k}.`)
          : [`${p}${k}`.replace(/_(zero|one|two|few|many|other)$/, '')],
      );
    const base = new Set(keys(SOCIAL_BUNDLES['uz-Latn']));
    for (const [lng, b] of Object.entries(SOCIAL_BUNDLES)) {
      expect({ lng, keys: [...new Set(keys(b))].sort() }).toEqual({ lng, keys: [...base].sort() });
    }
  });
});
