import type { OqimBatch, TrackSummary } from '@zornavo/shared';
import { TRACKS } from '@/api/mock/data';
import { createAutoplay, type AutoplayDeps } from '@/oqim/autoplay';
import { isOqimState, useOqim } from '@/oqim/core';
import { createPlayerStore, type PlayContext } from '@/player/store';
import type { PlayerEngine } from '@/player/types';
import { useRadio } from '@/social/radio';

const withUrl = (t: TrackSummary) => ({ ...t, url: `https://cdn.test/${t.id}.m3u8` });
const album = TRACKS.slice(0, 3).map(withUrl);
const similar = TRACKS.slice(3, 8);
const OFFLINE: PlayContext = {
  source: 'Yuklab olinganlar',
  playSource: 'library',
  contextId: 'downloads',
};
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const batch = (over: Partial<OqimBatch> = {}): OqimBatch =>
  ({
    sessionId: 's1',
    settings: useOqim.getState().settings,
    relaxed: [],
    tracks: similar,
    seed: { type: 'album', id: 'a1', title: 'Albom nomi' },
    ...over,
  }) as OqimBatch;

function setup(over: Partial<AutoplayDeps> = {}) {
  const engine = new Proxy({} as PlayerEngine, {
    get: (_t, p) => (p === 'then' ? undefined : async () => undefined),
  });
  const store = createPlayerStore({ engine, random: () => 0.4 });
  const deps = {
    enabled: jest.fn(() => true),
    access: jest.fn(() => ({ authed: true, canPlay: true, canTune: true })),
    online: jest.fn(() => true),
    isNetworkError: (e: unknown) => (e as Error).message === 'net',
    startOqim: jest.fn(async () => batch()),
    startRadio: jest.fn(async () => ({
      sessionId: 'r1',
      seed: { title: 'Albom nomi' },
      tracks: similar,
    })),
    offline: jest.fn((id: string) => ({ tracks: id ? [TRACKS[8]!] : [], context: OFFLINE })),
    label: (t: string) => `To'lqin: ${t}`,
    player: {
      getState: () => store.getState(),
      append: async (tracks: TrackSummary[]) => {
        for (const t of tracks) await store.getState().addToQueue(withUrl(t));
      },
      removeAt: (i: number) => store.getState().removeFromQueue(i),
      setHandover: (h: Parameters<AutoplayDeps['player']['setHandover']>[0]) =>
        store.getState().setHandover(h),
    },
    ...over,
  };
  const autoplay = createAutoplay(deps as unknown as AutoplayDeps);
  store.subscribe(() => void autoplay.check());
  const tick = async (position: number) => {
    store.getState().handleEngineEvent({ type: 'state', state: 'playing' });
    store.getState().handleEngineEvent({ type: 'progress', position, duration: 200, buffered: 0 });
    await settle();
  };
  const play = (i: number, ctx: object = {}) =>
    store.getState().playQueue(album, i, {
      source: 'Albom nomi',
      playSource: 'album',
      contextId: 'a1',
      ...ctx,
    });
  return { store, deps, tick, play };
}

describe('avtomatik davom ettirish', () => {
  beforeEach(() => {
    useOqim.setState({ sessionId: null, seed: null });
    useRadio.setState({ sessionId: null, seed: null });
  });

  it("albomning oxirgi qo'shig'ida bir marta so'raydi, kontekst to'lqin boshlanganda almashadi", async () => {
    const { store, deps, tick, play } = setup();
    await play(1);
    await tick(50);
    expect(deps.startOqim).not.toHaveBeenCalled(); // hali oxirgisi emas

    await store.getState().next();
    await tick(1);
    expect(deps.startOqim).not.toHaveBeenCalled(); // endi boshlandi
    await tick(4);
    await tick(5);
    expect(deps.startOqim).toHaveBeenCalledTimes(1);
    expect(deps.startOqim).toHaveBeenCalledWith(expect.anything(), { type: 'album', id: 'a1' });
    expect(store.getState().queue).toHaveLength(3 + similar.length);
    // Oxirgi albom qo'shig'i hali "albom"
    expect(store.getState()).toMatchObject({ playSource: 'album', source: 'Albom nomi' });

    const seen: (string | null)[] = [];
    store.subscribe((s, p) => {
      if (s.index !== p.index) seen.push(s.playSource);
    });
    store.getState().handleEngineEvent({ type: 'trackChanged', index: 3 });
    expect(seen).toEqual(['oqim']); // kuzatuvchi yangi trekni eski manba bilan ko'rmaydi
    expect(store.getState()).toMatchObject({
      source: "To'lqin: Albom nomi",
      contextId: 'oqim:s1',
      handover: null,
    });
    expect(isOqimState(store.getState())).toBe(true);
    expect(useOqim.getState().seed).toEqual({ type: 'album', id: 'a1', title: 'Albom nomi' });
  });

  it('pleylistda — oxirgi trek, artistda — artist; bepul tarifda radio dvigateli', async () => {
    const a = setup();
    await a.play(2, { playSource: 'playlist', contextId: 'p1' });
    await a.tick(5);
    expect(a.deps.startOqim).toHaveBeenCalledWith(expect.anything(), {
      type: 'track',
      id: album[2]!.id,
    });
    const b = setup({ access: () => ({ authed: true, canPlay: false, canTune: false }) });
    await b.play(2, { playSource: 'artist', contextId: 'ar1' });
    await b.tick(5);
    expect(b.deps.startRadio).toHaveBeenCalledWith('artist', 'ar1');
    await b.store.getState().next();
    expect(b.store.getState()).toMatchObject({ playSource: 'radio', contextId: 'radio:r1' });
    expect(useRadio.getState().source).toBe(b.store.getState().source);
  });

  it("sozlama o'chiq, takrorlash, uyqu taymeri, to'lqin ijrosi va mehmonda aralashmaydi", async () => {
    const cases: [Partial<AutoplayDeps>, (s: ReturnType<typeof setup>) => Promise<void>][] = [
      [{ enabled: () => false }, async (s) => s.play(2)],
      [{ access: () => ({ authed: false, canPlay: true, canTune: true }) }, async (s) => s.play(2)],
      [{ access: () => null }, async (s) => s.play(2)],
      [{}, async (s) => (await s.play(2), s.store.getState().cycleRepeat())],
      [{}, async (s) => (await s.play(2), s.store.getState().setSleepTimer('end'))],
      [{}, async (s) => s.play(2, { playSource: 'oqim', contextId: 'oqim:x' })],
      [{}, async (s) => s.play(2, { ...OFFLINE })],
    ];
    for (const [over, act] of cases) {
      const s = setup(over);
      await act(s);
      await s.tick(5);
      expect(s.deps.startOqim).not.toHaveBeenCalled();
      expect(s.store.getState().queue).toHaveLength(3);
    }
  });

  it("davomi qo'shilgandan keyin takrorlash yoqilsa — olib tashlanadi", async () => {
    const { store, tick, play } = setup();
    await play(2);
    await tick(5);
    expect(store.getState().queue.length).toBeGreaterThan(3);
    await store.getState().cycleRepeat();
    await settle();
    expect(store.getState().queue.map((q) => q.id)).toEqual(album.map((t) => t.id));
    expect(store.getState().handover).toBeNull();
  });

  it("boshqa navbat tanlansa kutilayotgan almashuv ham, kechikkan javob ham bekor bo'ladi", async () => {
    const { store, tick, play } = setup();
    await play(2);
    await tick(5);
    await play(0, { source: 'Boshqa', contextId: 'a2' });
    expect(store.getState()).toMatchObject({ handover: null, source: 'Boshqa', contextId: 'a2' });

    let done!: (b: OqimBatch) => void;
    const late = setup({ startOqim: () => new Promise((r) => (done = r)) });
    await late.play(2);
    await late.tick(5);
    await late.play(0);
    useOqim.setState({ sessionId: 'user' });
    done(batch({ sessionId: 'late' }));
    await settle();
    expect(late.store.getState().queue).toHaveLength(3);
    expect(useOqim.getState().sessionId).toBe('user');
  });

  it("internet bo'lmasa — yuklab olinganlar; xatoda qayta-qayta so'ramaydi", async () => {
    const a = setup({ online: () => false });
    await a.play(2);
    await a.tick(5);
    await a.store.getState().next();
    expect(a.store.getState()).toMatchObject({ ...OFFLINE, index: 3 });

    const b = setup({ startOqim: async () => Promise.reject(new Error('net')) });
    await b.play(2);
    await b.tick(5);
    expect(b.store.getState().queue).toHaveLength(4);

    const fail = jest.fn(async () => Promise.reject(new Error('500')));
    const c = setup({ startOqim: fail });
    await c.play(2);
    for (const p of [5, 6, 7]) await c.tick(p);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(c.store.getState().queue).toHaveLength(3);
  });

  it("kichik katalog: o'xshashi faqat shu albomdan bo'lsa ham musiqa to'xtamaydi", async () => {
    const { store, tick, play } = setup({ startOqim: async () => batch({ tracks: album }) });
    await play(2);
    await tick(5);
    expect(
      store
        .getState()
        .queue.slice(3)
        .map((q) => q.id),
    ).toEqual([album[0]!.id, album[1]!.id]);
  });
});
