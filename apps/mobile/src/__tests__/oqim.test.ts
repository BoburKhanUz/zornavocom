import {
  CLIENT_ENDPOINTS,
  OQIM_ACTIVITIES,
  OQIM_ENDPOINTS as EP,
  dislikesPageSchema,
  oqimBatchSchema,
  oqimFeedbackResultSchema,
  playerEntitlementsSchema,
  type OqimBatch,
  type TrackSummary,
} from '@zornavo/shared';
import { OQIM_SKY_KEYS, blendSkyPalette, hexToRgb, skyKeyOf } from '@zornavo/brand';
import { z } from 'zod';
import { createApiClient } from '@/api/client';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { createOqim, useOqim, type OqimPlayerState } from '@/oqim/core';
import { OQIM_BUNDLES } from '@/oqim/i18n';
import { oqimSummary, relaxedText } from '@/oqim/labels';
import { setOqimMockState } from '@/oqim/mock';

jest.mock('@/api', () => ({ client: {} }));
jest.mock('@/stores/auth', () => ({ useAuth: { getState: () => ({ status: 'guest' }) } }));

async function setup() {
  const server = createMockServer();
  const client = createApiClient({ transport: server.transport, tokenStore: createMemoryTokenStore() });
  const login = await client.post<{ tokens: { accessToken: string; refreshToken: string; expiresIn: number } }>(
    CLIENT_ENDPOINTS.auth.emailLogin,
    { email: 'demo@zornavo.com', password: 'zornavo123' },
    { auth: 'none', schema: z.any() },
  );
  await client.setTokens(login.tokens);
  return client;
}
const DEF = { activity: null, familiarity: 'mixed', moods: [], languages: [] };

describe('oqim mock server ↔ @zornavo/shared kontrakti', () => {
  afterEach(() => setOqimMockState(null));

  it('boshlash, davomi, feedback, doimiy dislike ro\'yxati', async () => {
    const c = await setup();
    const ent = await c.get('/player/entitlements', { auth: 'required', schema: playerEntitlementsSchema });
    expect(ent).toMatchObject({ oqimCanPlay: true, oqimCanTune: true });
    const b = await c.post(EP.start, { settings: { ...DEF, moods: ['calm'] } }, { auth: 'required', schema: oqimBatchSchema });
    expect(b.tracks.length).toBeGreaterThan(0);
    const target = b.tracks[0]!.id;
    const fb = await c.post(EP.feedback(b.sessionId), { trackId: target, kind: 'dislike' }, { auth: 'required', schema: oqimFeedbackResultSchema });
    expect(fb.excluded).toBe(true);
    for (let i = 0; i < 4; i++) {
      const n = await c.get(EP.next(b.sessionId), { auth: 'required', schema: oqimBatchSchema });
      expect(n.tracks.map((t) => t.id)).not.toContain(target);
    }
    const list = await c.get(EP.dislikes(), { auth: 'required', schema: dislikesPageSchema });
    expect(list.items.map((x) => x.track.id)).toEqual([target]);
    await c.del(EP.dislike(target), { auth: 'required', schema: z.any() });
    expect((await c.get(EP.dislikes(), { auth: 'required', schema: dislikesPageSchema })).items).toHaveLength(0);
  });

  it('kirish rejimlari: premium — 403; tuning_premium — standart ochiq, sozlash/dislike 403', async () => {
    const c = await setup();
    setOqimMockState({ access: 'premium' });
    expect(await c.get('/player/entitlements', { auth: 'required', schema: playerEntitlementsSchema })).toMatchObject({ oqimCanPlay: false, oqimCanTune: false });
    await expect(c.post(EP.start, { settings: DEF }, { auth: 'required', schema: oqimBatchSchema })).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });

    setOqimMockState({ access: 'tuning_premium' });
    const b = await c.post(EP.start, { settings: DEF }, { auth: 'required', schema: oqimBatchSchema });
    await expect(c.post(EP.start, { settings: { ...DEF, activity: 'workout' } }, { auth: 'required', schema: oqimBatchSchema })).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
    await expect(c.post(EP.feedback(b.sessionId), { trackId: b.tracks[0]!.id, kind: 'less_like_this' }, { auth: 'required', schema: oqimFeedbackResultSchema })).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
    await expect(c.post(EP.feedback(b.sessionId), { trackId: b.tracks[0]!.id, kind: 'skip', positionMs: 5000 }, { auth: 'required', schema: oqimFeedbackResultSchema })).resolves.toMatchObject({ earlySkip: true });
  });

  it('seedTrackId: urug\' to\'plamda yo\'q, shu artist oldinda; unga signal qabul qilinadi; noma\'lum — 404', async () => {
    const c = await setup();
    const catalog = await c.post(EP.start, { settings: DEF }, { auth: 'required', schema: oqimBatchSchema });
    const seed = catalog.tracks[0]!;
    const b = await c.post(EP.start, { settings: DEF, seedTrackId: seed.id }, { auth: 'required', schema: oqimBatchSchema });
    expect(b.seedTrackId).toBe(seed.id);
    expect(b.tracks.map((t) => t.id)).not.toContain(seed.id);
    await expect(c.post(EP.feedback(b.sessionId), { trackId: seed.id, kind: 'complete' }, { auth: 'required', schema: oqimFeedbackResultSchema })).resolves.toMatchObject({ accepted: true });
    await expect(c.post(EP.start, { settings: DEF, seedTrackId: '00000000-0000-4000-8000-000000000000' }, { auth: 'required', schema: oqimBatchSchema })).rejects.toMatchObject({ code: 'TRACK_NOT_FOUND' });
  });

  it('mos trek yo\'q — filtrlar yumshatiladi (relaxed)', async () => {
    const c = await setup();
    setOqimMockState({ empty: true });
    const b = await c.post(EP.start, { settings: { ...DEF, languages: ['ru'] } }, { auth: 'required', schema: oqimBatchSchema });
    expect(b.relaxed.length).toBeGreaterThan(0);
  });
});

const track = (n: number) => ({ id: `t${n}`, title: `T${n}`, durationSec: 100, explicit: false, coverUrl: null, artists: [], album: null, playCount: 0 }) as TrackSummary;
function fakePlayer() {
  let state: OqimPlayerState = { playSource: null, contextId: null, index: -1, position: 0, lastTransition: null, queue: [] };
  let skipAllowed = true;
  const player = {
    getState: () => state,
    set: (p: Partial<OqimPlayerState>) => {
      state = { ...state, ...p };
    },
    allowSkip: (v: boolean) => {
      skipAllowed = v;
    },
    playQueue: jest.fn(async (tracks: TrackSummary[], contextId: string) => {
      state = { ...state, playSource: 'oqim', contextId, index: 0, queue: tracks.map((t, i) => ({ id: t.id, key: `k${i}` })) };
    }),
    continueWith: jest.fn(async (tracks: TrackSummary[], contextId: string, _seedTitle: string) => {
      const cur = state.queue[state.index]!;
      state = { ...state, playSource: 'oqim', contextId, queue: [...state.queue.slice(0, state.index), cur, ...tracks.map((t) => ({ id: t.id, key: `w${t.id}` }))] };
    }),
    append: jest.fn(async (tracks: TrackSummary[]) => {
      state = { ...state, queue: [...state.queue, ...tracks.map((t) => ({ id: t.id, key: `x${t.id}` }))] };
    }),
    skip: jest.fn(async () => {
      if (!skipAllowed) return false;
      state = { ...state, index: state.index + 1, position: 0, lastTransition: 'skip' };
      return true;
    }),
    removeAt: jest.fn(async (i: number) => {
      state = { ...state, queue: state.queue.filter((_, j) => j !== i) };
    }),
  };
  return player;
}
const batch = (sid: string, ns: number[]): OqimBatch => ({ sessionId: sid, settings: DEF as OqimBatch['settings'], tracks: ns.map(track), relaxed: [] });

describe('oqim — mobil boshqaruv mantig\'i', () => {
  beforeEach(() => useOqim.setState({ sessionId: null, fetching: false, relaxed: [] }));

  function make() {
    const player = fakePlayer();
    const deps = {
      start: jest.fn(async () => batch('s1', [1, 2, 3, 4, 5, 6])),
      next: jest.fn(async () => batch('s1', [6, 7, 8])),
      feedback: jest.fn(async () => ({ accepted: true as const, excluded: false, earlySkip: false })),
      setDislike: jest.fn(async () => ({ active: true })),
      player,
    };
    return { o: createOqim(deps), deps, player };
  }

  it('boshlash → `oqim` konteksti; ≤ 3 qolganda takrorlarsiz to\'ldirish', async () => {
    const { o, deps, player } = make();
    await o.start(DEF as never);
    expect(player.playQueue).toHaveBeenCalledWith(expect.any(Array), 'oqim:s1');
    await o.topUp();
    expect(deps.next).not.toHaveBeenCalled();
    player.set({ index: 2 });
    await o.topUp();
    expect(player.getState().queue.map((q) => q.id)).toEqual(['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8']);
  });

  it('o\'tishlar: auto → complete, skip → skip (ms); dislike — bitta faol signal + skip; limit tugasa trek qoladi', async () => {
    const { o, deps, player } = make();
    await o.start(DEF as never);
    player.set({ position: 99 });
    let prev = player.getState();
    player.set({ index: 1, position: 0, lastTransition: 'auto' });
    o.observe(player.getState(), prev);
    expect(deps.feedback).toHaveBeenLastCalledWith('s1', { trackId: 't1', kind: 'complete', positionMs: 99000 });

    player.set({ position: 4 });
    prev = player.getState();
    expect(await o.rejectCurrent('dislike')).toBe(true);
    o.observe(player.getState(), prev);
    expect(deps.feedback).toHaveBeenCalledTimes(2);
    expect(deps.feedback).toHaveBeenLastCalledWith('s1', { trackId: 't2', kind: 'dislike', positionMs: 4000 });

    player.allowSkip(false);
    expect(await o.rejectCurrent('less_like_this')).toBe(false);
    expect(player.getState().index).toBe(2);
  });

  it('shu trekdan to\'lqin: joriy trek to\'xtamaydi, navbat oqim bilan almashtiriladi; aks holda urug\' + oqim', async () => {
    const { o, deps, player } = make();
    deps.start.mockImplementation(async () => ({ ...batch('s9', [9, 1, 2]), seedTrackId: 't9' }));
    // Urug' hozir ijroda (boshqa kontekstda): navbatning qolgani almashtiriladi, joriy trek kaliti o'zgarmaydi.
    player.set({ index: 1, queue: [{ id: 't0', key: 'a' }, { id: 't9', key: 'b' }, { id: 't5', key: 'c' }] });
    const r = await o.startFromTrack(track(9), DEF as never);
    expect(deps.start).toHaveBeenLastCalledWith(DEF, 't9');
    expect(r.count).toBe(2);
    expect(player.continueWith).toHaveBeenCalledWith([expect.objectContaining({ id: 't1' }), expect.objectContaining({ id: 't2' })], 'oqim:s9', 'T9');
    expect(player.getState().queue.map((q) => q.key)).toEqual(['a', 'b', 'wt1', 'wt2']);
    expect(useOqim.getState()).toMatchObject({ sessionId: 's9', seedTrackId: 't9', starting: false });
    // Urug' ijroda emas — urug' birinchi bo'lib ijro etiladi.
    player.set({ index: 0, queue: [{ id: 't3', key: 'z' }] });
    await o.startFromTrack(track(9), DEF as never);
    expect(player.playQueue).toHaveBeenLastCalledWith([expect.objectContaining({ id: 't9' }), expect.objectContaining({ id: 't1' }), expect.objectContaining({ id: 't2' })], 'oqim:s9', 'T9');
    // Oddiy start urug' belgisini tozalaydi.
    await o.start(DEF as never);
    expect(useOqim.getState().seedTrackId).toBeNull();
  });

  it('menyudan "yoqmadi" (joriy bo\'lmagan trek): doimiy ro\'yxat + navbatdan olib tashlash', async () => {
    const { o, deps, player } = make();
    await o.start(DEF as never);
    await o.dislikeTrack('t4');
    expect(deps.setDislike).toHaveBeenCalledWith('t4', true);
    expect(player.getState().queue.map((q) => q.id)).not.toContain('t4');
  });

  it('i18n: 4 tilda bir xil kalitlar, xulosa va "yumshatildi" matni', () => {
    const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    const base = keys(OQIM_BUNDLES['uz-Latn']).sort();
    for (const b of Object.values(OQIM_BUNDLES)) expect(keys(b).sort()).toEqual(base);
    expect(OQIM_BUNDLES.ru.title).toBe('Менинг тўлқиним');
    expect(OQIM_BUNDLES.en.title).toBe("Mening To‘lqinim");
    const t = (k: string, v?: Record<string, unknown>) => (v ? `${k}|${String(v.groups)}` : k);
    expect(oqimSummary({ activity: 'focus', familiarity: 'popular', moods: [], languages: ['instrumental'] }, t)).toEqual(['activity.focus', 'language.instrumental', 'familiarity.popular']);
    expect(relaxedText(['activity'], t)).toBe('relaxed|groups.activity');
  });

  it('"Kayfiyat osmoni": har bir palitra nomi 4 tilda bor, mashg‘ulot → palitra kaliti', () => {
    for (const b of Object.values(OQIM_BUNDLES)) for (const k of OQIM_SKY_KEYS) expect(typeof b.palette[k]).toBe('string');
    for (const a of OQIM_ACTIVITIES) expect(skyKeyOf(a)).toBe(a);
    expect(skyKeyOf(null)).toBe('default');
    // muqova rangi aralashtiriladi, glow esa doim oltin tomon tortiladi
    const plain = blendSkyPalette('focus');
    const mixed = blendSkyPalette('focus', [hexToRgb('#be185d')]);
    expect(mixed[1][0]).toBeGreaterThan(plain[1][0]);
  });
});
