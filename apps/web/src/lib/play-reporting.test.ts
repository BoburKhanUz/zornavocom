import type { ClientQueuedPlay, TrackSummary } from '@zornavo/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import type { AudioEngineLike } from '@/lib/audio/engine';
import { createPlayerStore, initialPlayerState, type PlayerState } from '@/stores/player';
import { createWebPlayReporter, endReasonFor, type KeyValueStore } from './play-reporting';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const track = (n: number): TrackSummary => ({
  id: id(n),
  title: `Trek ${n}`,
  durationSec: 200,
  explicit: false,
  coverUrl: null,
  artists: [],
  album: null,
  playCount: 0,
});

class MemStore implements KeyValueStore {
  map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}

const state = (over: Partial<PlayerState>): PlayerState => ({ ...initialPlayerState, ...over });
const item = (n: number, key = `k${n}`) => ({ key, track: track(n) });

function harness(
  send = vi.fn(async (events: ClientQueuedPlay[]) => ({
    accepted: events.length,
    duplicates: 0,
    counted: 0,
    rejected: [],
  })),
) {
  let t = Date.parse('2026-12-20T10:00:00Z');
  let seq = 0;
  const storage = new MemStore();
  const timers: Array<() => void> = [];
  const reporter = createWebPlayReporter({
    storage,
    send,
    uuid: () => id(9000 + ++seq),
    now: () => t,
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => undefined,
  });
  return { reporter, storage, send, timers, advance: (ms: number) => (t += ms) };
}

describe('web tinglash hodisalari', () => {
  it('skip belgisi: auto → completed, foydalanuvchi o‘tkazishi → skipped', () => {
    expect(endReasonFor('auto')).toBe('completed');
    expect(endReasonFor('skip')).toBe('skipped');
    expect(endReasonFor('jump')).toBe('skipped');
    expect(endReasonFor(null)).toBe('stopped');
  });

  it('seans: haqiqiy eshitilgan vaqt (pauzasiz), skip bilan yakunlanadi va yuboriladi', async () => {
    const h = harness();
    await h.reporter.setUser('u1');
    const queue = [item(1), item(2)];
    let prev: PlayerState | null = null;
    const push = (s: PlayerState) => {
      h.reporter.onPlayerState(s, prev);
      prev = s;
    };
    push(
      state({
        queue,
        index: 0,
        isPlaying: true,
        duration: 200,
        source: 'album',
        contextId: id(77),
      }),
    );
    h.advance(40_000);
    push(
      state({
        queue,
        index: 0,
        isPlaying: false,
        duration: 200,
        position: 40,
        source: 'album',
        contextId: id(77),
      }),
    );
    h.advance(60_000); // pauza hisoblanmaydi
    push(
      state({
        queue,
        index: 0,
        isPlaying: true,
        duration: 200,
        position: 40,
        source: 'album',
        contextId: id(77),
      }),
    );
    h.advance(5_000);
    push(
      state({
        queue,
        index: 1,
        isPlaying: true,
        duration: 200,
        lastTransition: 'skip',
        source: 'album',
        contextId: id(77),
      }),
    );
    await vi.waitFor(() => expect(h.timers.length).toBeGreaterThan(0));
    await h.reporter.flush();
    expect(h.send).toHaveBeenCalledOnce();
    const [ev] = h.send.mock.calls[0]![0];
    expect(ev).toMatchObject({
      trackId: id(1),
      durationListenedMs: 45_000,
      skipped: true,
      platform: 'web',
      contextType: 'album',
      contextId: id(77),
      source: 'album',
    });
  });

  it('tarmoq xatosida navbatda qoladi va keyin bir xil clientEventId bilan yuboriladi', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ statusCode: 0, code: 'NETWORK_ERROR', message: 'x' }))
      .mockImplementation(async (events: ClientQueuedPlay[]) => ({
        accepted: events.length,
        duplicates: 0,
        counted: 1,
        rejected: [],
      }));
    const h = harness(send);
    await h.reporter.setUser('u1');
    const queue = [item(1)];
    h.reporter.onPlayerState(state({ queue, index: 0, isPlaying: true, duration: 200 }), null);
    h.advance(35_000);
    h.reporter.onPlayerState(state({ queue: [], index: -1 }), null);
    await vi.waitFor(async () => expect(await h.reporter.pending()).toBe(1));
    await h.reporter.flush();
    expect(await h.reporter.pending()).toBe(1);
    expect(h.storage.getItem('zn-plays-v1:u1')).toContain(id(1));
    await h.reporter.flush();
    expect(await h.reporter.pending()).toBe(0);
    expect(send.mock.calls[0]![0][0].clientEventId).toBe(send.mock.calls[1]![0][0].clientEventId);
    expect(send.mock.calls[0]![0][0].occurredAt).toBe(send.mock.calls[1]![0][0].occurredAt);
  });

  it('sahifa yopilganda joriy seans saqlanadi va keyingi ochilishda yuboriladi', async () => {
    const h = harness();
    await h.reporter.setUser('u1');
    h.reporter.onPlayerState(
      state({ queue: [item(3)], index: 0, isPlaying: true, duration: 200 }),
      null,
    );
    h.advance(50_000);
    h.reporter.persistCurrent();
    expect(h.storage.getItem('zn-plays-current-v1:u1')).toContain(id(3));

    const send = vi.fn(async (events: ClientQueuedPlay[]) => ({
      accepted: events.length,
      duplicates: 0,
      counted: 1,
      rejected: [],
    }));
    const fresh = createWebPlayReporter({
      storage: h.storage,
      send,
      uuid: () => id(1),
      setTimer: () => 0,
      clearTimer: () => undefined,
    });
    await fresh.setUser('u1');
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0][0]).toMatchObject({
      trackId: id(3),
      durationListenedMs: 50_000,
      skipped: false,
    });
    expect(h.storage.getItem('zn-plays-current-v1:u1')).toBeNull();
  });

  it('kirmagan foydalanuvchi hodisasi yozilmaydi', async () => {
    const h = harness();
    h.reporter.onPlayerState(
      state({ queue: [item(1)], index: 0, isPlaying: true, duration: 200 }),
      null,
    );
    h.advance(40_000);
    h.reporter.onPlayerState(state({ queue: [], index: -1 }), null);
    await h.reporter.flush();
    expect(h.send).not.toHaveBeenCalled();
    expect(h.storage.map.size).toBe(0);
  });
});

const noopEngine = (): AudioEngineLike => ({
  load: async () => {},
  play: async () => {},
  pause: () => {},
  seek: () => {},
  setVolume: () => {},
  stop: () => {},
  setListeners: () => {},
});

describe('skip limiti (web pleyer)', () => {
  it('foydalanuvchi "keyingi" bossa ?skip=1 so‘raladi; limit tugasa joriy trek qoladi va xabar chiqadi', async () => {
    const calls: Array<{ n: string; skip: boolean }> = [];
    let limit = 1;
    const onSkipLimit = vi.fn();
    const store = createPlayerStore({
      engine: noopEngine(),
      canPlay: () => true,
      onAuthRequired: () => {},
      onSkipLimit,
      resolveStream: async (t, o) => {
        calls.push({ n: t.title, skip: Boolean(o?.skip) });
        if (o?.skip && limit-- <= 0)
          throw new ApiError({
            statusCode: 429,
            code: 'SKIP_LIMIT_REACHED',
            message: 'x',
            details: { retryAfterSec: 600, limit: 6 },
          });
        return { url: `s:${t.title}`, type: 'hls', quality: 'normal', expiresAt: null };
      },
    });
    await store.getState().playQueue([1, 2, 3].map(track), 0);
    store.setState({ position: 42 });
    await store.getState().next();
    expect(store.getState().index).toBe(1);
    expect(store.getState().lastTransition).toBe('skip');
    store.setState({ position: 17 });
    await store.getState().next();
    expect(store.getState().index).toBe(1);
    expect(store.getState().position).toBe(17);
    expect(onSkipLimit).toHaveBeenCalledWith({ retryAfterSec: 600, limit: 6 });
    // Avtomatik o'tish (trek tugadi) skip hisoblanmaydi.
    await store.getState().next(true);
    expect(store.getState().index).toBe(2);
    expect(calls.map((c) => c.skip)).toEqual([false, true, true, false]);
  });
});
