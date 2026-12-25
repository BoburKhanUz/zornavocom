import type { TrackSummary } from '@zornavo/shared';
import { TRACKS } from '@/api/mock/data';
import { createSkipAuthorizer } from '@/features/listener/skipLimit';
import { bindStreamRefresh } from '@/features/streamRefresh';
import { offlinePlaceholder } from '@/lib/offline/playbackWindow';
import {
  createStreamResolver,
  isPendingStreamUrl,
  needsStreamUrl,
  pendingStreamUrl,
  toPrepared,
} from '@/lib/streamUrls';
import { createPlayerStore, RECOVER_AGAIN_AFTER_SEC } from '@/player/store';
import type { EngineEvent, PlayerEngine } from '@/player/types';

const T0 = Date.parse('2026-12-23T10:00:00Z');
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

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

/** Soxta API: har so'rovda yangi imzo, TTL 300 s (API standart MEDIA_URL_TTL_SEC). */
function fakeApi(clock: { t: number }, ttlSec = 300) {
  let n = 0;
  const fetch = jest.fn(async (trackId: string) => {
    n++;
    return {
      url: `https://cdn.test/${trackId}.m3u8?exp=${clock.t + ttlSec * 1000}&sig=s${n}`,
      expiresAt: new Date(clock.t + ttlSec * 1000).toISOString(),
      gainDb: -2,
    };
  });
  return fetch;
}

const pending = (t: TrackSummary) => ({ ...t, url: pendingStreamUrl(t.id) });
const tracks = TRACKS.slice(0, 6);

function setup(opts: { ttlSec?: number } = {}) {
  const clock = { t: T0 };
  const fetch = fakeApi(clock, opts.ttlSec);
  const resolver = createStreamResolver({ fetch, now: () => clock.t });
  const e = fakeEngine();
  const store = createPlayerStore({
    engine: e.engine,
    now: () => clock.t,
    prepare: (item) => resolver.resolve(item),
    recover: (item) => resolver.resolve(item, { force: true }),
  });
  return { clock, fetch, resolver, store, ...e };
}

describe('lib/streamUrls', () => {
  it('toPrepared / needsStreamUrl', () => {
    expect(toPrepared({ url: 'https://x', expiresAt: '2026-12-23T10:05:00Z', gainDb: -1 })).toEqual(
      { url: 'https://x', expiresAt: T0 + 300_000, gainDb: -1 },
    );
    expect(toPrepared({ url: 'https://x', expiresAt: null })).toEqual({
      url: 'https://x',
      expiresAt: null,
      gainDb: null,
    });
    const base = { id: 't1', key: 't1:1' };
    expect(needsStreamUrl({ ...base, url: pendingStreamUrl('t1') }, T0)).toBe(true);
    expect(needsStreamUrl({ ...base, url: 'https://cdn/x', urlExpiresAt: T0 + 30_000 }, T0)).toBe(
      true,
    );
    expect(needsStreamUrl({ ...base, url: 'https://cdn/x', urlExpiresAt: T0 + 120_000 }, T0)).toBe(
      false,
    );
    expect(needsStreamUrl({ ...base, url: 'https://cdn/x', urlExpiresAt: null }, T0)).toBe(false);
    expect(needsStreamUrl({ ...base, url: offlinePlaceholder('t1') }, T0)).toBe(false);
    expect(needsStreamUrl({ ...base, url: 'file:///tmp/t1.m4a' }, T0)).toBe(false);
    expect(needsStreamUrl({ ...base, url: pendingStreamUrl('t1'), ad: {} }, T0)).toBe(false);
  });

  it("resolver: parallel so'rovlar birlashtiriladi; kerak bo'lmasa null; force — doim yangi", async () => {
    const clock = { t: T0 };
    const fetch = fakeApi(clock);
    const r = createStreamResolver({ fetch, now: () => clock.t });
    const item = { id: 't1', key: 'k', url: pendingStreamUrl('t1') };
    const [a, b] = await Promise.all([r.resolve(item), r.resolve(item)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(await r.resolve({ ...item, url: a!.url, urlExpiresAt: a!.expiresAt })).toBeNull();
    expect(
      await r.resolve({ ...item, url: a!.url, urlExpiresAt: a!.expiresAt }, { force: true }),
    ).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await r.resolve({ ...item, url: offlinePlaceholder('t1') }, { force: true })).toBeNull();
  });
});

describe('pleyer: kechiktirilgan havolalar', () => {
  it("playQueue: faqat boshlang'ich trek havolasi olinadi (muddat va gainDb bilan), qolganlari belgi", async () => {
    const { store, fetch } = setup();
    await store.getState().playQueue(tracks.map(pending), 2);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(tracks[2]!.id);
    const q = store.getState().queue;
    expect(q[2]!.url).toMatch(/^https:\/\/cdn\.test\//);
    expect(q[2]!.urlExpiresAt).toBe(T0 + 300_000);
    expect(q[2]!.gainDb).toBe(-2);
    expect(q.filter((i) => isPendingStreamUrl(i.url))).toHaveLength(5);
  });

  it("keyingiga o'tishdan oldin belgi yoki eskirgan havola yangilanadi", async () => {
    const { store, fetch, clock } = setup();
    await store.getState().playQueue(tracks.map(pending), 0);
    await store.getState().next();
    expect(fetch).toHaveBeenLastCalledWith(tracks[1]!.id);
    // 10 daqiqa pauza → "oldingi" trekka qaytish: eski havola eskirgan, yangisi olinadi.
    clock.t += 10 * 60_000;
    store.setState({ position: 0 });
    const before = fetch.mock.calls.length;
    await store.getState().previous();
    expect(fetch.mock.calls.length).toBe(before + 1);
    expect(store.getState().queue[0]!.urlExpiresAt).toBe(clock.t + 300_000);
  });

  it('uzoq pauzadan keyin play — joriy havola yangilanadi va pozitsiyadan davom etadi', async () => {
    const { store, clock, calls } = setup();
    await store.getState().playQueue(tracks.map(pending), 0);
    store.setState({ position: 95, status: 'paused' });
    clock.t += 20 * 60_000;
    calls.length = 0;
    await store.getState().play();
    expect(calls.map((c) => c[0])).toEqual(['replace', 'seekTo', 'play']);
    expect(calls[1]).toEqual(['seekTo', 95]);
  });

  it('CDN xatosi (401/403) — qayta imzolab bir marta takrorlanadi, pozitsiya saqlanadi', async () => {
    const { store, fetch, calls } = setup();
    const emit = (e: EngineEvent) => store.getState().handleEngineEvent(e);
    await store.getState().playQueue(tracks.map(pending), 0);
    const oldUrl = store.getState().queue[0]!.url;
    store.setState({ position: 42 });
    calls.length = 0;
    emit({ type: 'error', message: 'HTTP 403' });
    expect(store.getState().status).toBe('loading');
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(store.getState().queue[0]!.url).not.toBe(oldUrl);
    expect(calls.map((c) => c[0])).toEqual(['replace', 'seekTo', 'play']);
    expect(calls[1]).toEqual(['seekTo', 42]);
    expect(store.getState().error).toBeNull();
    // Darhol yana xato — ikkinchi marta takrorlanmaydi, xato ko'rsatiladi.
    emit({ type: 'error', message: 'HTTP 403' });
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(store.getState().status).toBe('error');
    // Yana RECOVER_AGAIN_AFTER_SEC eshitilgandan keyin (uzun trek) — yana bir marta mumkin.
    store.setState({ position: 42 + RECOVER_AGAIN_AFTER_SEC + 1, status: 'playing' });
    emit({ type: 'error', message: 'HTTP 403' });
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("qayta imzolash muvaffaqiyatsiz — xato ko'rsatiladi; recover yo'q — darhol xato", async () => {
    const { store, fetch } = setup();
    const emit = (e: EngineEvent) => store.getState().handleEngineEvent(e);
    await store.getState().playQueue(tracks.map(pending), 0);
    fetch.mockRejectedValueOnce(new Error('offline'));
    emit({ type: 'error', message: 'net' });
    await flush();
    expect(store.getState()).toMatchObject({ status: 'error', error: 'net' });

    const e = fakeEngine();
    const plain = createPlayerStore({ engine: e.engine });
    await plain.getState().playQueue([{ ...tracks[0]!, url: 'https://cdn/x' }]);
    plain.getState().handleEngineEvent({ type: 'error', message: 'boom' });
    expect(plain.getState()).toMatchObject({ status: 'error', error: 'boom' });
  });

  it("skip ruxsati javobidagi havola ishlatiladi (stream qayta so'ralmaydi)", async () => {
    const clock = { t: T0 };
    const fetch = fakeApi(clock);
    const resolver = createStreamResolver({ fetch, now: () => clock.t });
    const e = fakeEngine();
    const streamApi = jest.fn(async (id: string) => ({
      url: `https://cdn.test/${id}.m3u8?sig=skip`,
      expiresAt: new Date(T0 + 300_000).toISOString(),
      gainDb: -4,
      type: 'hls',
    }));
    const store = createPlayerStore({
      engine: e.engine,
      now: () => clock.t,
      prepare: (i) => resolver.resolve(i),
      authorizeSkip: createSkipAuthorizer(streamApi),
    });
    await store.getState().playQueue(tracks.map(pending), 0);
    expect(fetch).toHaveBeenCalledTimes(1);
    await store.getState().next({ userInitiated: true });
    expect(streamApi).toHaveBeenCalledWith(tracks[1]!.id, { skip: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(store.getState().queue[1]).toMatchObject({
      url: expect.stringContaining('sig=skip'),
      urlExpiresAt: T0 + 300_000,
      gainDb: -4,
    });
  });

  it('skip ruxsati offline nusxani CDN havolasi bilan almashtirmaydi', async () => {
    const e = fakeEngine();
    const streamApi = jest.fn(async (id: string) => ({
      url: `https://cdn.test/${id}.m3u8`,
      expiresAt: null,
    }));
    const store = createPlayerStore({
      engine: e.engine,
      authorizeSkip: createSkipAuthorizer(streamApi),
    });
    await store.getState().playQueue(
      [
        { ...tracks[0]!, url: 'https://cdn/a' },
        { ...tracks[1]!, url: offlinePlaceholder(tracks[1]!.id) },
      ],
      0,
    );
    await store.getState().next({ userInitiated: true });
    expect(store.getState().queue[1]!.url).toBe(offlinePlaceholder(tracks[1]!.id));
  });
});

describe('features/streamRefresh', () => {
  it("oyna (joriy + 2): belgilar uchun havola olinadi, uzoqdagilar — yo'q", async () => {
    const { store, fetch, resolver, clock } = setup();
    await store.getState().playQueue(tracks.map(pending), 0);
    const off = bindStreamRefresh(store, resolver, { now: () => clock.t });
    await flush();
    const ids = fetch.mock.calls.map((c) => c[0]);
    expect(ids).toEqual([tracks[0]!.id, tracks[1]!.id, tracks[2]!.id]);
    expect(
      store
        .getState()
        .queue.slice(3)
        .every((i) => isPendingStreamUrl(i.url)),
    ).toBe(true);
    // Native fonda keyingi trekka o'tdi → oyna siljiydi.
    store.getState().handleEngineEvent({ type: 'trackChanged', index: 1 });
    await flush();
    expect(fetch.mock.calls.map((c) => c[0])).toContain(tracks[3]!.id);
    off();
  });

  it('keyingi trek havolasi joriy tugaguncha yetmasa — tugashga 30 s qolganda yangilanadi (oldin emas)', async () => {
    const { store, fetch, resolver, clock } = setup();
    await store.getState().playQueue(tracks.map(pending), 0);
    const off = bindStreamRefresh(store, resolver, { now: () => clock.t });
    await flush();
    const nextUrl = store.getState().queue[1]!.url;
    const calls = fetch.mock.calls.length;
    // 4,5 daqiqalik trek; 230 s o'tdi (havola 70 s qoldi) — hali tugashga 40 s: yangilanmaydi.
    clock.t += 230_000;
    store
      .getState()
      .handleEngineEvent({ type: 'progress', position: 230, duration: 270, buffered: 270 });
    await flush();
    expect(fetch.mock.calls.length).toBe(calls);
    // 245 s: tugashga 25 s; keyingi havola 55 s qoldi < 25 s + 60 s zaxira → yangilanadi.
    clock.t += 15_000;
    store
      .getState()
      .handleEngineEvent({ type: 'progress', position: 245, duration: 270, buffered: 270 });
    await flush();
    expect(fetch.mock.calls.length).toBe(calls + 1);
    expect(store.getState().queue[1]!.url).not.toBe(nextUrl);
    expect(store.getState().queue[1]!.urlExpiresAt).toBe(clock.t + 300_000);
    // Keyingi progress hodisalari qayta so'ramaydi.
    store
      .getState()
      .handleEngineEvent({ type: 'progress', position: 246, duration: 270, buffered: 270 });
    await flush();
    expect(fetch.mock.calls.length).toBe(calls + 1);
    off();
  });

  it("tarmoq xatosi — element belgi bo'lib qoladi (o'tishda yana urinadi); uzilgandan keyin ishlamaydi", async () => {
    const { store, fetch, resolver, clock } = setup();
    await store.getState().playQueue(tracks.map(pending), 0);
    fetch.mockRejectedValue(new Error('offline'));
    const off = bindStreamRefresh(store, resolver, { now: () => clock.t });
    await flush();
    expect(isPendingStreamUrl(store.getState().queue[1]!.url)).toBe(true);
    off();
    fetch.mockClear();
    store.getState().handleEngineEvent({ type: 'trackChanged', index: 1 });
    await flush();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('features/playback.resolveUrls', () => {
  it("havola oldindan so'ralmaydi: offline nusxa — offline belgi, qolganlari — stream belgisi", async () => {
    jest.resetModules();
    jest.doMock('expo-router', () => ({ router: { push: jest.fn() } }));
    jest.doMock('@/lib/offline', () => ({
      getOfflineStore: () => ({
        has: (id: string) => id === tracks[1]!.id,
        isLicenseValid: () => true,
      }),
    }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { resolveUrls } = require('@/features/playback') as typeof import('@/features/playback');
    const out = await resolveUrls(tracks.slice(0, 3));
    expect(out.map((t) => t.url)).toEqual([
      pendingStreamUrl(tracks[0]!.id),
      offlinePlaceholder(tracks[1]!.id),
      pendingStreamUrl(tracks[2]!.id),
    ]);
  });
});
