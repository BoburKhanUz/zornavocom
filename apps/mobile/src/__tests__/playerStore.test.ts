import type { TrackSummary } from '@zornavo/shared';
import { TRACKS } from '@/api/mock/data';
import { createPlayerStore, shuffled } from '@/player/store';
import type { EngineEvent, PlayerEngine } from '@/player/types';

type Call = [string, ...unknown[]];

function fakeEngine() {
  const calls: Call[] = [];
  let listener: ((e: EngineEvent) => void) | null = null;
  const rec =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const engine: PlayerEngine = {
    setup: rec('setup'),
    setQueue: rec('setQueue') as PlayerEngine['setQueue'],
    rebuildAround: rec('rebuildAround') as PlayerEngine['rebuildAround'],
    add: rec('add') as PlayerEngine['add'],
    remove: rec('remove') as PlayerEngine['remove'],
    replace: rec('replace') as PlayerEngine['replace'],
    move: rec('move') as PlayerEngine['move'],
    skipTo: rec('skipTo') as PlayerEngine['skipTo'],
    play: rec('play') as PlayerEngine['play'],
    pause: rec('pause') as PlayerEngine['pause'],
    seekTo: rec('seekTo') as PlayerEngine['seekTo'],
    setRepeat: rec('setRepeat') as PlayerEngine['setRepeat'],
    reset: rec('reset') as PlayerEngine['reset'],
    subscribe: (l) => {
      listener = l;
      return () => (listener = null);
    },
  };
  return {
    engine,
    calls,
    emit: (e: EngineEvent) => listener?.(e),
    names: () => calls.map((c) => c[0]),
  };
}

const withUrl = (t: TrackSummary) => ({ ...t, url: `https://cdn.test/${t.id}.m3u8` });
const tracks = TRACKS.slice(0, 5).map(withUrl);

function setup(opts: { now?: () => number } = {}) {
  const fe = fakeEngine();
  let t = 0;
  const timers: { fn: () => void; ms: number }[] = [];
  const store = createPlayerStore({
    engine: fe.engine,
    random: () => 0.42,
    now: opts.now ?? (() => t),
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: () => undefined,
  });
  fe.engine.subscribe((e) => store.getState().handleEngineEvent(e));
  return { store, ...fe, timers, advance: (ms: number) => (t += ms) };
}

describe('player store', () => {
  it('plays a queue from the given index', async () => {
    const { store, calls } = setup();
    await store.getState().playQueue(tracks, 2, { source: 'album' });
    const s = store.getState();
    expect(s.index).toBe(2);
    expect(s.queue).toHaveLength(5);
    expect(s.source).toBe('album');
    expect(calls[0]?.[0]).toBe('setQueue');
    expect(calls[0]?.[2]).toBe(2);
  });

  it('next/previous respect queue bounds and repeat mode', async () => {
    const { store } = setup();
    await store.getState().playQueue(tracks, 4);
    expect(await store.getState().next()).toBe(false);
    expect(store.getState().index).toBe(4);

    await store.getState().cycleRepeat(); // all
    expect(store.getState().repeat).toBe('all');
    expect(await store.getState().next()).toBe(true);
    expect(store.getState().index).toBe(0);

    await store.getState().previous(); // index 0 + repeat all -> last
    expect(store.getState().index).toBe(4);
  });

  it('previous restarts the track after 3 seconds', async () => {
    const { store, calls, emit } = setup();
    await store.getState().playQueue(tracks, 1);
    emit({ type: 'progress', position: 12, duration: 200, buffered: 30 });
    await store.getState().previous();
    expect(store.getState().index).toBe(1);
    expect(calls.at(-1)).toEqual(['seekTo', 0]);
  });

  it('skipRestart (muqovani surish) goes to the previous track even after 3 seconds', async () => {
    const { store, emit } = setup();
    await store.getState().playQueue(tracks, 1);
    emit({ type: 'progress', position: 12, duration: 200, buffered: 30 });
    await store.getState().previous({ skipRestart: true });
    expect(store.getState().index).toBe(0);
    // Birinchi trekda oldingisi yo'q — boshidan
    emit({ type: 'progress', position: 12, duration: 200, buffered: 30 });
    await store.getState().previous({ skipRestart: true });
    expect(store.getState().index).toBe(0);
    expect(store.getState().position).toBe(0);
  });

  it('cycles repeat off → all → one → off and informs the engine', async () => {
    const { store, calls } = setup();
    for (const expected of ['all', 'one', 'off']) {
      await store.getState().cycleRepeat();
      expect(store.getState().repeat).toBe(expected);
    }
    expect(calls.filter((c) => c[0] === 'setRepeat').map((c) => c[1])).toEqual([
      'all',
      'one',
      'off',
    ]);
  });

  it('shuffle keeps the current track first and can restore the original order', async () => {
    const { store, calls } = setup();
    await store.getState().playQueue(tracks, 2);
    const currentId = store.getState().queue[2]!.id;
    await store.getState().toggleShuffle();
    let s = store.getState();
    expect(s.shuffle).toBe(true);
    expect(s.index).toBe(0);
    expect(s.queue[0]!.id).toBe(currentId);
    expect(new Set(s.queue.map((q) => q.id))).toEqual(new Set(tracks.map((t) => t.id)));
    expect(calls.at(-1)?.[0]).toBe('rebuildAround');

    await store.getState().toggleShuffle();
    s = store.getState();
    expect(s.shuffle).toBe(false);
    expect(s.queue.map((q) => q.id)).toEqual(tracks.map((t) => t.id));
    expect(s.index).toBe(2);
  });

  it('shuffled() is a permutation', () => {
    const out = shuffled([1, 2, 3, 4, 5], () => 0.3);
    expect(out.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('addToQueue appends and playNext inserts after current', async () => {
    const { store, calls } = setup();
    await store.getState().playQueue(tracks.slice(0, 3), 0);
    const extra = withUrl(TRACKS[10]!);
    await store.getState().addToQueue(extra);
    expect(store.getState().queue.at(-1)!.id).toBe(extra.id);
    const nxt = withUrl(TRACKS[11]!);
    await store.getState().playNext(nxt);
    expect(store.getState().queue[1]!.id).toBe(nxt.id);
    expect(calls.at(-1)).toEqual(['add', [expect.objectContaining({ title: nxt.title })], 1]);
  });

  it('addToQueue with an empty queue starts playback', async () => {
    const { store } = setup();
    await store.getState().addToQueue(tracks[0]!);
    expect(store.getState().index).toBe(0);
  });

  it('removeFromQueue keeps the current track index consistent', async () => {
    const { store } = setup();
    await store.getState().playQueue(tracks, 3);
    await store.getState().removeFromQueue(0);
    expect(store.getState().index).toBe(2);
    expect(store.getState().queue[2]!.id).toBe(tracks[3]!.id);
    await store.getState().removeFromQueue(2); // current — ignored
    expect(store.getState().queue).toHaveLength(4);
  });

  it('moveInQueue reorders and tracks the current item', async () => {
    const { store } = setup();
    await store.getState().playQueue(tracks, 1);
    await store.getState().moveInQueue(1, 4);
    expect(store.getState().index).toBe(4);
    expect(store.getState().queue[4]!.id).toBe(tracks[1]!.id);
  });

  it('enforces the hourly skip limit for user-initiated skips only', async () => {
    const { store, advance } = setup();
    store.getState().setSkipLimit(2);
    await store.getState().playQueue(tracks, 0);
    expect(await store.getState().next({ userInitiated: true })).toBe(true);
    expect(await store.getState().next({ userInitiated: true })).toBe(true);
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    expect(store.getState().index).toBe(2);
    expect(await store.getState().next()).toBe(true); // automatic advance is not a skip
    advance(3600_001);
    expect(store.getState().canSkip()).toBe(true);
  });

  it('Next on the last track (repeat off): stops gracefully and counts as a skip', async () => {
    const { store, names, calls } = setup();
    store.getState().setSkipLimit(2);
    await store.getState().playQueue(tracks, 4);
    calls.length = 0;
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    const s = store.getState();
    expect(s.index).toBe(4);
    expect(s.status).toBe('paused');
    expect(s.position).toBe(0);
    expect(names()).toEqual(['pause', 'seekTo']);
    expect(calls[1]).toEqual(['seekTo', 0]);
    expect(s.skipLog).toHaveLength(1); // bepul tarif: limit sarflanadi (boshqa skiplar bilan bir xil)
    // Limit tugagan bo'lsa — skip rad etiladi (skip limiti oynasi), ijroga tegilmaydi.
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    expect(store.getState().skipLog).toHaveLength(2);
    calls.length = 0;
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    expect(store.getState().skipDenied).not.toBeNull();
    expect(names()).toEqual([]);
  });

  it('automatic advance on the last track and wave (oqim) queues are unaffected', async () => {
    const { store, names, calls } = setup();
    await store.getState().playQueue(tracks, 4);
    calls.length = 0;
    expect(await store.getState().next()).toBe(false);
    expect(names()).toEqual([]);
    expect(store.getState().skipLog).toHaveLength(0);
    await store.getState().playQueue(tracks, 4, { playSource: 'oqim', contextId: 'oqim:s1' });
    calls.length = 0;
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    expect(names()).toEqual([]); // to'lqin navbati fonda to'ldiriladi — to'xtatilmaydi
  });

  it('syncs index from engine trackChanged events and ignores invalid ones', async () => {
    const { store, emit } = setup();
    await store.getState().playQueue(tracks, 0);
    emit({ type: 'trackChanged', index: 3 });
    expect(store.getState().index).toBe(3);
    emit({ type: 'trackChanged', index: 99 });
    expect(store.getState().index).toBe(3);
  });

  it('routes remote (lock screen) actions to store actions', async () => {
    const { store, emit, names } = setup();
    await store.getState().playQueue(tracks, 0);
    emit({ type: 'remote', action: 'next' });
    await Promise.resolve();
    expect(store.getState().index).toBe(1);
    emit({ type: 'remote', action: 'pause' });
    await Promise.resolve();
    expect(names()).toContain('pause');
  });

  it('sleep timer pauses after the given minutes', async () => {
    const { store, timers, names } = setup();
    await store.getState().playQueue(tracks, 0);
    store.getState().setSleepTimer(15);
    expect(store.getState().sleepTimerEndsAt).toBe(15 * 60_000);
    expect(timers[0]?.ms).toBe(15 * 60_000);
    timers[0]!.fn();
    expect(store.getState().sleepTimerEndsAt).toBeNull();
    expect(names()).toContain('pause');
  });

  it('"end of track" sleep timer pauses on the next track change', async () => {
    const { store, emit, names } = setup();
    await store.getState().playQueue(tracks, 0);
    store.getState().setSleepTimer('end');
    emit({ type: 'trackChanged', index: 1 });
    expect(store.getState().sleepAtTrackEnd).toBe(false);
    expect(names()).toContain('pause');
  });

  it('play after the queue ended restarts from the beginning', async () => {
    const { store, emit, calls } = setup();
    await store.getState().playQueue(tracks, 0);
    emit({ type: 'queueEnded' });
    expect(store.getState().status).toBe('ended');
    await store.getState().play();
    expect(calls.slice(-2)).toEqual([['seekTo', 0], ['play']]);
  });

  it('reset clears the queue but keeps the repeat preference', async () => {
    const { store } = setup();
    await store.getState().playQueue(tracks, 0);
    await store.getState().cycleRepeat();
    await store.getState().reset();
    expect(store.getState().queue).toHaveLength(0);
    expect(store.getState().index).toBe(-1);
    expect(store.getState().repeat).toBe('all');
  });
});

describe('remoteControlsFor / rntpOptionsFor — reklama vaqtida tashqi tugmalar', () => {
  const { remoteControlsFor, adSkippableAt } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/player/store') as typeof import('@/player/store');
  const ad = {
    token: 't',
    creativeId: 'c',
    campaignId: 'k',
    format: 'audio',
    placement: 'between_tracks',
    title: null,
    body: null,
    clickUrl: null,
    mediaUrl: 'https://cdn/x.mp3',
    durationMs: 30_000,
    skippableAfterMs: 5_000,
  } as never;
  const item = (over: object = {}) =>
    ({
      id: 'x',
      key: 'x:1',
      url: 'u',
      title: 't',
      durationSec: 30,
      explicit: false,
      coverUrl: null,
      artists: [],
      album: null,
      playCount: 0,
      ...over,
    }) as never;

  it('oddiy trek — hammasi ruxsat', () => {
    expect(remoteControlsFor({ queue: [item()], index: 0, position: 0 })).toEqual({
      next: true,
      previous: true,
      seek: true,
    });
    expect(remoteControlsFor({ queue: [], index: -1, position: 0 })).toEqual({
      next: true,
      previous: true,
      seek: true,
    });
  });

  it("reklama — surish/oldingi yo'q; keyingi faqat skippableAfterMs dan keyin", () => {
    expect(remoteControlsFor({ queue: [item({ ad })], index: 0, position: 4.9 })).toEqual({
      next: false,
      previous: false,
      seek: false,
    });
    expect(remoteControlsFor({ queue: [item({ ad })], index: 0, position: 5 })).toEqual({
      next: true,
      previous: false,
      seek: false,
    });
    expect(adSkippableAt(item({ ad: { ...(ad as object), skippableAfterMs: null } }), 100)).toBe(
      false,
    );
  });

  it("native: capability ro'yxati reklama rejimida qisqaradi", () => {
    const { rntpOptionsFor } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/player/engine.native') as typeof import('@/player/engine.native');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Capability } = require('react-native-track-player');
    Object.assign(Capability, {
      Play: 'play',
      Pause: 'pause',
      Stop: 'stop',
      SkipToNext: 'next',
      SkipToPrevious: 'prev',
      SeekTo: 'seek',
    });
    expect(rntpOptionsFor({ next: true, previous: true, seek: true }).capabilities).toEqual([
      'play',
      'pause',
      'next',
      'prev',
      'seek',
      'stop',
    ]);
    const locked = rntpOptionsFor({ next: false, previous: false, seek: false });
    expect(locked.capabilities).toEqual(['play', 'pause', 'stop']);
    expect(locked.compactCapabilities).toEqual(['play', 'pause']);
  });
});

describe('player store — sekin prepare poygasi', () => {
  it('kechikkan playQueue yangi tanlangan navbatni bosib ketmaydi', async () => {
    const fe = fakeEngine();
    let releaseSlow!: (v: string) => void;
    const store = createPlayerStore({
      engine: fe.engine,
      prepare: (item) =>
        item.id === tracks[0]!.id
          ? new Promise<string>((r) => (releaseSlow = r))
          : Promise.resolve(null),
    });
    const slow = store.getState().playQueue([tracks[0]!], 0); // offline: shifr ochilmoqda
    await store.getState().playQueue([tracks[1]!], 0); // foydalanuvchi boshqa trekni bosdi
    releaseSlow('file:///tmp/a.m4a');
    await slow;
    expect(store.getState().queue.map((q) => q.id)).toEqual([tracks[1]!.id]);
    expect(fe.names().filter((n) => n === 'setQueue')).toHaveLength(1);
  });

  it('prepare kutilayotganda navbat almashsa skipTo eski indeksga o‘tmaydi', async () => {
    const fe = fakeEngine();
    let release!: (v: string | null) => void;
    let hold = false;
    const store = createPlayerStore({
      engine: fe.engine,
      prepare: () =>
        hold ? new Promise<string | null>((r) => (release = r)) : Promise.resolve(null),
    });
    await store.getState().playQueue(tracks, 0);
    hold = true;
    const jump = store.getState().skipTo(3);
    hold = false;
    await store.getState().playQueue([tracks[4]!, tracks[2]!], 0);
    release(null);
    expect(await jump).toBe(false);
    expect(store.getState().index).toBe(0);
    expect(store.getState().queue[0]!.id).toBe(tracks[4]!.id);
  });
});
