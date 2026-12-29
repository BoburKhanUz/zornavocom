import type { TrackSummary } from '@zornavo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { oqimSummary, relaxedText } from './oqim-labels';

const track = (n: number): TrackSummary => ({
  id: `t${n}`,
  title: `T${n}`,
  durationSec: 200,
  explicit: false,
  coverUrl: null,
  artists: [],
  album: null,
  playCount: 0,
});

interface S {
  queue: Array<{ key: string; track: TrackSummary }>;
  index: number;
  source: string;
  contextId: string | null;
  position: number;
  isBuffering: boolean;
  lastTransition: string | null;
  playQueue: ReturnType<typeof vi.fn>;
  addToQueue: ReturnType<typeof vi.fn>;
  removeAt: ReturnType<typeof vi.fn>;
  clearUpcoming: ReturnType<typeof vi.fn>;
  next: ReturnType<typeof vi.fn>;
}
import type { StoreApi } from 'zustand/vanilla';
const store: StoreApi<S> = createStore<S>(() => ({
  queue: [],
  index: 0,
  source: 'oqim',
  contextId: null,
  position: 0,
  isBuffering: false,
  lastTransition: null,
  playQueue: vi.fn(
    async (tracks: TrackSummary[], _i: number, source: string, contextId: string) => {
      store.setState({
        queue: tracks.map((t, i) => ({ key: `k${i}`, track: t })),
        index: 0,
        source,
        contextId,
      });
    },
  ),
  addToQueue: vi.fn((t: TrackSummary) =>
    store.setState((s: S) => ({ queue: [...s.queue, { key: `x${t.id}`, track: t }] })),
  ),
  removeAt: vi.fn((i: number) =>
    store.setState((s: S) => ({ queue: s.queue.filter((_, j) => j !== i) })),
  ),
  clearUpcoming: vi.fn(() => store.setState((s: S) => ({ queue: s.queue.slice(0, s.index + 1) }))),
  next: vi.fn(async () =>
    store.setState((s: S) => ({ index: s.index + 1, lastTransition: 'skip', position: 0 })),
  ),
}));

const oqim = { start: vi.fn(), next: vi.fn(), feedback: vi.fn(), setDislike: vi.fn() };
vi.mock('@/lib/api', () => ({ api: { oqim } }));
vi.mock('@/stores/player-instance', () => ({ getPlayerStore: () => store }));

const m = await import('./oqim-store');
const batch = (sid: string, ns: number[], relaxed: string[] = []) => ({
  sessionId: sid,
  settings: { activity: null, familiarity: 'mixed', moods: [], languages: [] },
  tracks: ns.map(track),
  relaxed,
});
/** Pleyer o'tishini kuzatuvchiga uzatadi (OqimController'dagi obuna kabi). */
const transition = (patch: Partial<S>) => {
  const prev = store.getState();
  store.setState(patch);
  m.observeTransition(store.getState() as never, prev as never);
};

describe('oqim — klient holati', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.resetOqimObserver();
    m.useOqim.setState({ sessionId: null, fetching: false, relaxed: [] });
    oqim.feedback.mockResolvedValue({ accepted: true, excluded: false, earlySkip: false });
  });

  it('boshlash: navbat `oqim` manbasi va sessiya konteksti bilan; relaxed saqlanadi', async () => {
    oqim.start.mockResolvedValue(batch('s1', [1, 2, 3, 4, 5, 6], ['mood']));
    const r = await m.startOqim({
      activity: 'workout',
      familiarity: 'mixed',
      moods: ['calm'],
      languages: [],
    });
    expect(r).toEqual({ count: 6, relaxed: ['mood'] });
    expect(store.getState().playQueue).toHaveBeenCalledWith(
      expect.any(Array),
      0,
      'oqim',
      'oqim:s1',
    );
    expect(m.useOqim.getState()).toMatchObject({ sessionId: 's1', relaxed: ['mood'] });
    expect(m.isOqimPlaying()).toBe(true);
  });

  it("shu trekdan to'lqin: joriy trek to'xtamaydi, keyingi navbat almashtiriladi; aks holda urug' + oqim", async () => {
    oqim.start.mockResolvedValue({ ...batch('s7', [7, 1, 2]), seedTrackId: 't7' });
    store.setState({
      queue: [
        { key: 'a', track: track(3) },
        { key: 'b', track: track(7) },
        { key: 'c', track: track(9) },
      ],
      index: 1,
      source: 'album',
      contextId: 'alb',
    });
    const def = { activity: null, familiarity: 'mixed' as const, moods: [], languages: [] };
    const r = await m.startOqimFromTrack(track(7), def);
    expect(oqim.start).toHaveBeenLastCalledWith(def, { type: 'track', id: 't7' });
    expect(r.count).toBe(2);
    expect(store.getState().playQueue).not.toHaveBeenCalled();
    expect(store.getState().queue.map((q) => q.key)).toEqual(['a', 'b', 'xt1', 'xt2']);
    expect(store.getState()).toMatchObject({ source: 'oqim', contextId: 'oqim:s7', index: 1 });
    expect(m.useOqim.getState().seed).toEqual({ type: 'track', id: 't7', title: 'T7' });
    expect(m.isOqimPlaying()).toBe(true);
    // Urug' ijroda emas — urug' birinchi bo'lib ijro etiladi; oddiy start urug'ni tozalaydi.
    store.setState({ queue: [{ key: 'z', track: track(4) }], index: 0 });
    await m.startOqimFromTrack(track(7), def);
    expect(store.getState().playQueue).toHaveBeenLastCalledWith(
      [track(7), track(1), track(2)],
      0,
      'oqim',
      'oqim:s7',
    );
    oqim.start.mockResolvedValue(batch('s8', [5]));
    await m.startOqim(def);
    expect(m.useOqim.getState().seed).toBeNull();
  });

  it("artist / albomdan to'lqin: oqim urug' bilan, navbat `oqim` konteksti; seed serverdan", async () => {
    oqim.start.mockResolvedValue({
      ...batch('s9', [1, 2, 3]),
      seed: { type: 'artist', id: 'a1', title: 'Artist' },
    });
    const def = { activity: null, familiarity: 'mixed' as const, moods: [], languages: [] };
    const r = await m.startOqimFromSeed({ type: 'artist', id: 'a1', title: 'A' }, def);
    expect(oqim.start).toHaveBeenLastCalledWith(def, { type: 'artist', id: 'a1' });
    expect(r.count).toBe(3);
    expect(store.getState().playQueue).toHaveBeenLastCalledWith(
      [track(1), track(2), track(3)],
      0,
      'oqim',
      'oqim:s9',
    );
    expect(m.useOqim.getState().seed).toEqual({ type: 'artist', id: 'a1', title: 'Artist' });
    oqim.start.mockResolvedValue(batch('s10', [4]));
    await m.startOqimFromSeed({ type: 'album', id: 'b1', title: 'Albom' }, def);
    expect(m.useOqim.getState().seed).toEqual({ type: 'album', id: 'b1', title: 'Albom' });
  });

  it("mos trek yo'q: navbat o'zgarmaydi, count 0", async () => {
    oqim.start.mockResolvedValue(batch('s0', []));
    const before = store.getState().queue;
    expect(
      (await m.startOqim({ activity: null, familiarity: 'mixed', moods: [], languages: [] })).count,
    ).toBe(0);
    expect(store.getState().queue).toBe(before);
  });

  it("≤ 3 trek qolganda keyingi to'plam takrorlarsiz qo'shiladi; boshqa kontekstda — yo'q", async () => {
    oqim.start.mockResolvedValue(batch('s2', [1, 2, 3, 4, 5, 6]));
    await m.startOqim({ activity: null, familiarity: 'mixed', moods: [], languages: [] });
    await m.topUpOqim();
    expect(oqim.next).not.toHaveBeenCalled();
    store.setState({ index: 2 });
    oqim.next.mockResolvedValue(batch('s2', [6, 7, 8]));
    await m.topUpOqim();
    expect(oqim.next).toHaveBeenCalledWith('s2');
    expect(store.getState().queue.map((q) => q.track.id)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
      't7',
      't8',
    ]);

    store.setState({ contextId: 'album:x', index: 7 });
    oqim.next.mockClear();
    await m.topUpOqim();
    expect(oqim.next).not.toHaveBeenCalled();
  });

  it("kichik katalog: yangi trek yo'q — oxirgi trekda takror qo'shiladi, to'lqin to'xtamaydi", async () => {
    oqim.start.mockResolvedValue(batch('s9', [1, 2, 3]));
    await m.startOqim({ activity: null, familiarity: 'mixed', moods: [], languages: [] });
    oqim.next.mockClear();
    oqim.next.mockResolvedValue(batch('s9', [2, 3]));
    await m.topUpOqim();
    await m.topUpOqim();
    expect(oqim.next).toHaveBeenCalledTimes(1);
    store.setState({ index: 2 });
    oqim.next.mockRejectedValueOnce({ statusCode: 503 }); // vaqtinchalik xato — sessiya saqlanadi
    await m.topUpOqim();
    expect(m.useOqim.getState().sessionId).toBe('s9');
    store.setState((s) => ({
      queue: s.queue.map((q, i) => (i === 2 ? { ...q, key: 'again' } : q)),
    }));
    oqim.next.mockResolvedValue(batch('s9', [1, 2]));
    await m.topUpOqim();
    expect(store.getState().queue.map((q) => q.track.id)).toEqual(['t1', 't2', 't3', 't1', 't2']);
  });

  it("o'tishlar: tugasa — complete, qo'lda — skip (pozitsiya ms); skip limiti rad etsa — yuborilmaydi", async () => {
    oqim.start.mockResolvedValue(batch('s3', [1, 2, 3, 4, 5, 6]));
    await m.startOqim({ activity: null, familiarity: 'mixed', moods: [], languages: [] });
    store.setState({ position: 199 });
    transition({ index: 1, lastTransition: 'auto', position: 0 });
    expect(oqim.feedback).toHaveBeenLastCalledWith('s3', {
      trackId: 't1',
      kind: 'complete',
      positionMs: 199000,
    });

    store.setState({ position: 12 });
    transition({ index: 2, lastTransition: 'skip', position: 0, isBuffering: true });
    expect(oqim.feedback).toHaveBeenCalledTimes(1); // yuklanguncha kutiladi
    transition({ isBuffering: false });
    expect(oqim.feedback).toHaveBeenLastCalledWith('s3', {
      trackId: 't2',
      kind: 'skip',
      positionMs: 12000,
    });

    // Skip limiti: pleyer oldingi trekka qaytadi — signal yo'q.
    store.setState({ position: 5 });
    transition({ index: 3, lastTransition: 'skip', position: 0, isBuffering: true });
    transition({ index: 2, lastTransition: null, position: 5, isBuffering: false });
    expect(oqim.feedback).toHaveBeenCalledTimes(2);
  });

  it('"Yoqmadi": faol signal + keyingi trek; passiv skip takror yuborilmaydi', async () => {
    oqim.start.mockResolvedValue(batch('s4', [1, 2, 3, 4, 5, 6]));
    await m.startOqim({ activity: null, familiarity: 'mixed', moods: [], languages: [] });
    store.setState({ position: 3 });
    const prev = store.getState();
    await m.rejectCurrent('dislike');
    m.observeTransition(store.getState() as never, prev as never);
    expect(oqim.feedback).toHaveBeenCalledTimes(1);
    expect(oqim.feedback).toHaveBeenCalledWith('s4', {
      trackId: 't1',
      kind: 'dislike',
      positionMs: 3000,
    });
    expect(store.getState().next).toHaveBeenCalled();
  });

  it('oqimdan tashqarida menyudan "Yoqmadi": doimiy ro\'yxat, navbatdagi nusxalar olib tashlanadi', async () => {
    store.setState({
      queue: [1, 2, 3, 2].map((n, i) => ({ key: `q${i}`, track: track(n) })),
      index: 0,
      source: 'album',
      contextId: 'album:1',
    });
    oqim.setDislike.mockResolvedValue({ active: true });
    await m.dislikeTrack(track(2));
    expect(oqim.setDislike).toHaveBeenCalledWith('t2', true);
    expect(store.getState().queue.map((q) => q.track.id)).toEqual(['t1', 't3']);
  });

  it('xulosa chiplari va "yumshatildi" matni i18n kalitlari orqali', () => {
    const t = (k: string, v?: Record<string, string>) => (v ? `${k}:${JSON.stringify(v)}` : k);
    expect(
      oqimSummary(
        { activity: 'workout', familiarity: 'discover', moods: ['calm'], languages: ['uz'] },
        t,
      ),
    ).toEqual(['activity.workout', 'mood.calm', 'language.uz', 'familiarity.discover']);
    expect(
      oqimSummary({ activity: null, familiarity: 'mixed', moods: [], languages: [] }, t),
    ).toEqual([]);
    expect(relaxedText(['mood', 'language'], t)).toBe(
      'relaxed:{"groups":"groups.mood, groups.language"}',
    );
  });
});
