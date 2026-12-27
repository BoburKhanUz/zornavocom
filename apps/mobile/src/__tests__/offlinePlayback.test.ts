import { randomBytes } from 'crypto';
import type { TrackSummary } from '@zornavo/shared';
import { TRACKS } from '@/api/mock/data';
import { bindOfflinePlayback } from '@/features/offlinePlayback';
import { createInstallKeyProvider } from '@/lib/offline/crypto';
import {
  createOfflinePlaybackWindow,
  offlinePlaceholder,
  placeholderTrackId,
  windowIndices,
} from '@/lib/offline/playbackWindow';
import { createOfflineStore, type OfflineFs } from '@/lib/offline/store';
import { createPlayerStore } from '@/player/store';
import type { EngineEvent, PlayerEngine } from '@/player/types';

const random = (n: number) => new Uint8Array(randomBytes(n));
const IDS = [
  'b1000000-0000-4000-8000-000000000001',
  'b1000000-0000-4000-8000-000000000002',
  'b1000000-0000-4000-8000-000000000003',
  'b1000000-0000-4000-8000-000000000004',
];

function memoryFs(): OfflineFs & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    write: async (p, b) => void files.set(p, new Uint8Array(b)),
    read: async (p) => {
      const f = files.get(p);
      if (!f) throw new Error('ENOENT');
      return f;
    },
    exists: (p) => files.has(p),
    remove: (p) => void files.delete(p),
    list: (dir) =>
      [...files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1)),
    uri: (p) => `file:///cache/${p}`,
  };
}
const tmpFiles = (fs: { files: Map<string, Uint8Array> }) =>
  [...fs.files.keys()].filter((k) => k.startsWith('offline-tmp/'));

function fakeEngine() {
  const calls: [string, ...unknown[]][] = [];
  let listener: ((e: EngineEvent) => void) | null = null;
  const rec =
    (name: string) =>
    async (...args: unknown[]) =>
      void calls.push([name, ...args]);
  const engine = {
    setup: rec('setup'),
    setQueue: rec('setQueue'),
    rebuildAround: rec('rebuildAround'),
    add: rec('add'),
    remove: rec('remove'),
    replace: rec('replace'),
    move: rec('move'),
    skipTo: rec('skipTo'),
    play: rec('play'),
    pause: rec('pause'),
    seekTo: rec('seekTo'),
    setRepeat: rec('setRepeat'),
    reset: rec('reset'),
    subscribe: (l: (e: EngineEvent) => void) => {
      listener = l;
      return () => (listener = null);
    },
  } as unknown as PlayerEngine;
  return { engine, calls, emit: (e: EngineEvent) => listener?.(e) };
}

async function setup() {
  const fs = memoryFs();
  const store = createOfflineStore({
    fs,
    keys: createInstallKeyProvider({ get: async () => null, set: async () => undefined }, random),
    random,
    licenseTtlMs: 3600_000,
  });
  for (const id of IDS) await store.save(id, new TextEncoder().encode(`audio-${id}`));
  const win = createOfflinePlaybackWindow(store);
  const fe = fakeEngine();
  const player = createPlayerStore({ engine: fe.engine, prepare: (it) => win.prepare(it) });
  fe.engine.subscribe((e) => player.getState().handleEngineEvent(e));
  const listeners: ((s: string) => void)[] = [];
  const appState = {
    addEventListener: (_: 'change', l: (s: string) => void) => (
      listeners.push(l),
      { remove: () => undefined }
    ),
  };
  const unbind = bindOfflinePlayback(player, win, appState, (u) => store.tempTrackOf(u));
  const tracks = IDS.map((id, i) => ({
    ...(TRACKS[i] as TrackSummary),
    id,
    url: offlinePlaceholder(id),
  }));
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    fs,
    store,
    win,
    fe,
    player,
    tracks,
    appState: (s: string) => listeners.forEach((l) => l(s)),
    unbind,
    settle,
  };
}

describe('offline ijro oynasi (W21)', () => {
  it('windowIndices: joriy + keyingi, repeat all da aylanadi', () => {
    expect(windowIndices(4, 1, 'off')).toEqual([1, 2]);
    expect(windowIndices(4, 3, 'off')).toEqual([3]);
    expect(windowIndices(4, 3, 'all')).toEqual([3, 0]);
    expect(windowIndices(1, 0, 'all')).toEqual([0]);
    expect(windowIndices(0, -1, 'off')).toEqual([]);
    expect(placeholderTrackId(offlinePlaceholder(IDS[0]!))).toBe(IDS[0]);
    expect(placeholderTrackId('https://cdn/x.m3u8')).toBeNull();
  });

  it("vaqtinchalik nusxa tasodifiy nomli, faqat joriy+keyingi trek uchun; trek almashganda eskisi darhol o'chadi", async () => {
    const { fs, store, player, tracks, settle } = await setup();
    // Navbat qo'yilganda hech narsa ochilmaydi — faqat boshlang'ich trek (prepare) va keyingisi (oyna).
    await player.getState().playQueue(tracks, 0, { shuffle: false });
    await settle();
    let q = player.getState().queue;
    expect(q[0]!.url).toMatch(/^file:\/\/\/cache\/offline-tmp\/[0-9a-f]{32}\.m4a$/);
    expect(q[1]!.url).toMatch(/offline-tmp\//);
    expect(q[2]!.url).toBe(offlinePlaceholder(IDS[2]!));
    expect(q[3]!.url).toBe(offlinePlaceholder(IDS[3]!));
    expect(tmpFiles(fs)).toHaveLength(2);
    for (const f of tmpFiles(fs)) for (const id of IDS) expect(f).not.toContain(id);

    // Keyingi trek: 0-trek nusxasi o'chadi va belgiga qaytadi, 2-trek ochiladi.
    await player.getState().next();
    await settle();
    q = player.getState().queue;
    expect(q[0]!.url).toBe(offlinePlaceholder(IDS[0]!));
    expect(q[2]!.url).toMatch(/offline-tmp\//);
    expect(tmpFiles(fs)).toHaveLength(2);
    expect(store.isOpen(IDS[0]!)).toBe(false);

    // Ixtiyoriy trekka sakrash: nusxa o'tishdan OLDIN ochiladi (dvigatel belgini yuklamaydi).
    await player.getState().skipTo(3);
    await settle();
    expect(player.getState().queue[3]!.url).toMatch(/offline-tmp\//);
    expect(tmpFiles(fs)).toHaveLength(1);
  });

  it("to'xtatish (navbat tozalandi) — barcha nusxalar o'chadi", async () => {
    const { fs, player, tracks, settle } = await setup();
    await player.getState().playQueue(tracks, 1, { shuffle: false });
    await settle();
    expect(tmpFiles(fs).length).toBeGreaterThan(0);
    await player.getState().reset();
    await settle();
    expect(tmpFiles(fs)).toEqual([]);
  });

  it("fonga o'tish: pauzada — hammasi o'chadi va davom ettirilganda qayta ochiladi; ijroda — oyna saqlanadi", async () => {
    const { fs, fe, player, tracks, appState, settle } = await setup();
    await player.getState().playQueue(tracks, 0, { shuffle: false });
    await settle();
    fe.emit({ type: 'state', state: 'playing' });
    appState('background');
    expect(tmpFiles(fs)).toHaveLength(2); // fonda ijro davom etadi — joriy + keyingi

    fe.emit({ type: 'state', state: 'paused' });
    fe.emit({ type: 'progress', position: 42, duration: 180, buffered: 60 });
    appState('background');
    await settle();
    expect(tmpFiles(fs)).toEqual([]);
    expect(player.getState().queue.every((it) => placeholderTrackId(it.url))).toBe(true);

    fe.calls.length = 0;
    await player.getState().play();
    await settle();
    expect(player.getState().queue[0]!.url).toMatch(/offline-tmp\//);
    expect(fe.calls.map((c) => c[0])).toEqual(['replace', 'seekTo', 'play']);
    expect(fe.calls[1]).toEqual(['seekTo', 42]);
    fe.emit({ type: 'state', state: 'playing' });
    await settle();
    await settle();
    expect(tmpFiles(fs)).toHaveLength(2);
  });

  it("ishga tushishda purgeTemp oldingi sessiya qoldiqlarini o'chiradi", async () => {
    const { fs, store } = await setup();
    await fs.write('offline-tmp/deadbeef.m4a', new Uint8Array([1, 2, 3]));
    store.purgeTemp();
    expect(tmpFiles(fs)).toEqual([]);
  });
});
