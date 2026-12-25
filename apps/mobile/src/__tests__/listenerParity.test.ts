import {
  appUpdateState,
  clientChartSchema,
  clientFlagsSchema,
  clientGenreDetailSchema,
  clientMoodDetailSchema,
  clientPublicSettingsSchema,
  clientQueuedPlaySchema,
  compareCatalogs,
  createPlayOutbox,
  createPlayTracker,
  maintenanceMessage,
  resolveListenerFlag,
  skipLimitRetryMinutes,
  type ClientQueuedPlay,
} from '@zornavo/shared';
import type { StateStorage } from 'zustand/middleware';
import { createApiClient, type StoredTokens, type TokenStore } from '@/api/client';
import { ApiError } from '@/api/errors';
import { TRACKS } from '@/api/mock/data';
import { createMockServer } from '@/api/mock/server';
import { createPlayReporter, reasonFor } from '@/features/listener/playReporting';
import { createSkipAuthorizer } from '@/features/listener/skipLimit';
import lEn from '@/i18n/listener/en';
import lRu from '@/i18n/listener/ru';
import lUzCyrl from '@/i18n/listener/uz-Cyrl';
import lUzLatn from '@/i18n/listener/uz-Latn';
import { createPlayerStore, initialPlayerState, type PlayerState } from '@/player/store';
import type { PlayerEngine, QueueItem } from '@/player/types';

const T1 = TRACKS[0]!;
const T2 = TRACKS[1]!;

function memoryStorage(): StateStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  };
}

let uuidSeq = 0;
const uuid = () => `00000000-0000-4000-8000-${(++uuidSeq).toString(16).padStart(12, '0')}`;

const item = (t: typeof T1, key: string, url = 'https://cdn.test/a.m3u8'): QueueItem => ({
  ...t,
  key,
  url,
});

describe('play tracker (shared)', () => {
  it('counts only time actually played, caps at track duration and sends occurredAt of the first play', () => {
    let now = 1_000_000;
    const events: ClientQueuedPlay[] = [];
    const tr = createPlayTracker({
      now: () => now,
      uuid,
      platform: 'ios',
      appVersion: '1.2.3',
      onEvent: (e) => events.push(e),
    });
    tr.begin({ key: 'k1', trackId: T1.id, durationSec: 100, source: 'album' });
    now += 5000; // pauzada — hisoblanmaydi
    tr.setPlaying(true);
    const startedAt = now;
    now += 20_000;
    tr.setPlaying(false);
    now += 60_000;
    tr.setPlaying(true);
    now += 15_000;
    tr.end('skipped');
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(clientQueuedPlaySchema.parse(e)).toBeTruthy();
    expect(e).toMatchObject({
      trackId: T1.id,
      durationListenedMs: 35_000,
      skipped: true,
      source: 'album',
      platform: 'ios',
      appVersion: '1.2.3',
      isOffline: false,
    });
    expect(e.occurredAt).toBe(new Date(startedAt).toISOString());
  });

  it('treats a skip near the end as completed, drops sub-second blips, maps unknown sources to other', () => {
    let now = 0;
    const events: ClientQueuedPlay[] = [];
    const tr = createPlayTracker({ now: () => now, uuid, onEvent: (e) => events.push(e) });
    tr.begin({ key: 'a', trackId: T1.id, durationSec: 60, source: 'Konsta albomi' });
    tr.setPlaying(true);
    now += 58_000;
    tr.begin({ key: 'b', trackId: T2.id, durationSec: 60 }, 'skipped');
    now += 400;
    tr.end('skipped');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      trackId: T1.id,
      skipped: false,
      source: 'other',
      durationListenedMs: 58_000,
    });
  });

  it('repeat-one loop starts a new session (no over-long event that the server would flag)', () => {
    let now = 0;
    const events: ClientQueuedPlay[] = [];
    const tr = createPlayTracker({ now: () => now, uuid, onEvent: (e) => events.push(e) });
    tr.begin({ key: 'a', trackId: T1.id, durationSec: 30 });
    tr.setPlaying(true);
    for (let s = 1; s <= 30; s++) {
      now += 1000;
      tr.position(s);
    }
    now += 1000;
    tr.position(1);
    now += 10_000;
    tr.end('stopped');
    expect(events.map((e) => e.durationListenedMs)).toEqual([30_000, 10_000]);
    expect(new Set(events.map((e) => e.clientEventId)).size).toBe(2);
  });

  it('ignores non-uuid track ids (local/demo items)', () => {
    const events: ClientQueuedPlay[] = [];
    let now = 0;
    const tr = createPlayTracker({ now: () => now, uuid, onEvent: (e) => events.push(e) });
    tr.begin({ key: 'x', trackId: 'local-1', durationSec: 60 });
    tr.setPlaying(true);
    now += 40_000;
    tr.end('completed');
    expect(events).toEqual([]);
  });
});

describe('play outbox (shared)', () => {
  const ev = (id: string, at = new Date().toISOString()): ClientQueuedPlay => ({
    clientEventId: id,
    trackId: T1.id,
    occurredAt: at,
    durationListenedMs: 40_000,
    source: 'other',
    skipped: false,
    isOffline: false,
  });
  const mem = () => {
    let list: ClientQueuedPlay[] = [];
    return {
      load: async () => list,
      save: async (l: ClientQueuedPlay[]) => void (list = l),
      get: () => list,
    };
  };

  it('keeps events on network error and sends them idempotently once online', async () => {
    const storage = mem();
    let online = false;
    const sent: string[][] = [];
    const box = createPlayOutbox({
      storage,
      send: async (events) => {
        if (!online) throw new ApiError(0, 'NETWORK_ERROR', 'offline');
        sent.push(events.map((e) => e.clientEventId));
        return { accepted: events.length, duplicates: 0, counted: events.length, rejected: [] };
      },
      classifyError: (e) =>
        e instanceof ApiError &&
        e.statusCode >= 400 &&
        e.statusCode < 500 &&
        e.statusCode !== 429 &&
        e.statusCode !== 401
          ? 'drop'
          : 'retry',
    });
    await box.enqueue(ev(uuid()));
    await box.enqueue(ev(uuid()));
    const r1 = await box.flush();
    expect(r1).toMatchObject({ sent: 0, failed: true, remaining: 2 });
    online = true;
    const r2 = await box.flush();
    expect(r2).toMatchObject({ sent: 2, failed: false, remaining: 0 });
    expect(sent).toHaveLength(1);
    // Bir xil clientEventId qayta navbatga tushsa — dublikat qilinmaydi.
    const id = uuid();
    await box.enqueue(ev(id));
    await box.enqueue(ev(id));
    expect(await box.size()).toBe(1);
  });

  it('drops server-rejected events and 4xx batches, expires events older than the server window, batches by 200', async () => {
    const storage = mem();
    const batches: number[] = [];
    let mode: 'reject' | 'bad' | 'ok' = 'reject';
    const box = createPlayOutbox({
      storage,
      send: async (events) => {
        batches.push(events.length);
        if (mode === 'bad') throw new ApiError(400, 'VALIDATION_ERROR', 'bad');
        return {
          accepted: events.length - 1,
          duplicates: 0,
          counted: 0,
          rejected:
            mode === 'reject'
              ? [{ index: 0, clientEventId: events[0]!.clientEventId, code: 'TRACK_NOT_FOUND' }]
              : [],
        };
      },
      classifyError: (e) => (e instanceof ApiError && e.statusCode === 400 ? 'drop' : 'retry'),
    });
    await box.enqueue(ev(uuid(), new Date(Date.now() - 20 * 24 * 3600_000).toISOString()));
    await box.enqueue(ev(uuid()));
    const r = await box.flush();
    // Eskirgan hodisa navbatga umuman tushmaydi; server rad etgani tashlanadi.
    expect(r).toMatchObject({ sent: 0, dropped: 1, remaining: 0 });
    mode = 'bad';
    await box.enqueue(ev(uuid()));
    expect(await box.flush()).toMatchObject({ dropped: 1, remaining: 0, failed: false });
    mode = 'ok';
    batches.length = 0;
    for (let i = 0; i < 450; i++) await box.enqueue(ev(uuid()));
    expect(await box.flush()).toMatchObject({ sent: 450, remaining: 0 });
    expect(batches).toEqual([200, 200, 50]);
  });

  it('terminates even if storage never persists removals', async () => {
    const list = [ev(uuid())];
    let calls = 0;
    const box = createPlayOutbox({
      storage: { load: async () => list, save: async () => undefined },
      send: async (events) => {
        calls++;
        return { accepted: events.length, duplicates: 0, counted: 0, rejected: [] };
      },
      classifyError: () => 'retry',
    });
    await box.flush();
    expect(calls).toBe(1);
  });
});

describe('mobile play reporter', () => {
  const state = (patch: Partial<PlayerState>): PlayerState => ({ ...initialPlayerState, ...patch });

  it('reports a skip and a completion from player state changes, queues offline and flushes per user', async () => {
    let now = 10_000_000;
    const storage = memoryStorage();
    const sent: ClientQueuedPlay[][] = [];
    let online = false;
    const timers: (() => void)[] = [];
    const rep = createPlayReporter({
      storage,
      now: () => now,
      uuid,
      platform: 'android',
      appVersion: '0.1.0',
      send: async (events) => {
        if (!online) throw new ApiError(0, 'NETWORK_ERROR', 'offline');
        sent.push(events);
        return { accepted: events.length, duplicates: 0, counted: events.length, rejected: [] };
      },
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => undefined,
    });
    await rep.setUser('u1');
    const q = [item(T1, 'k1'), item(T2, 'k2', 'file:///offline/t2.m4a')];
    let prev: PlayerState | null = null;
    const push = (s: PlayerState) => {
      rep.onPlayerState(s, prev);
      prev = s;
    };
    push(
      state({
        queue: q,
        index: 0,
        status: 'playing',
        playSource: 'album',
        source: 'Albom',
        lastTransition: 'jump',
      }),
    );
    now += 12_000;
    push(
      state({ queue: q, index: 1, status: 'playing', playSource: 'album', lastTransition: 'skip' }),
    );
    now += T2.durationSec * 1000;
    push(
      state({ queue: q, index: 1, status: 'ended', playSource: 'album', lastTransition: 'skip' }),
    );
    await new Promise((r) => setTimeout(r, 0));
    await rep.flush();
    expect(await rep.pending()).toBe(2);
    online = true;
    await rep.flush();
    const all = sent.flat();
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({
      trackId: T1.id,
      skipped: true,
      durationListenedMs: 12_000,
      platform: 'android',
      isOffline: false,
    });
    expect(all[1]).toMatchObject({ trackId: T2.id, skipped: false, isOffline: true });
    expect(await rep.pending()).toBe(0);
    // Boshqa foydalanuvchining navbati alohida.
    expect([...storage.data.keys()].every((k) => k.includes('u1'))).toBe(true);
  });

  it('restores a session that was cut by an app kill on next start', async () => {
    let now = 50_000_000;
    const storage = memoryStorage();
    const sent: ClientQueuedPlay[] = [];
    const mk = () =>
      createPlayReporter({
        storage,
        now: () => now,
        uuid,
        send: async (events) => {
          sent.push(...events);
          return { accepted: events.length, duplicates: 0, counted: 0, rejected: [] };
        },
        setTimer: () => 0,
        clearTimer: () => undefined,
      });
    const first = mk();
    await first.setUser('u2');
    first.onPlayerState(state({ queue: [item(T1, 'k')], index: 0, status: 'playing' }), null);
    now += 45_000;
    await first.persistCurrent();
    expect(sent).toEqual([]);
    // ilova o'ldirildi → yangi jarayon: saqlangan seans hodisa sifatida yuboriladi
    const second = mk();
    await second.setUser('u2');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ trackId: T1.id, durationListenedMs: 45_000, skipped: false });
    expect(storage.data.get('zornavo.plays.current.v1.u2')).toBeUndefined();
  });

  it('maps transitions to end reasons', () => {
    expect(reasonFor('auto')).toBe('completed');
    expect(reasonFor('skip')).toBe('skipped');
    expect(reasonFor('jump')).toBe('skipped');
    expect(reasonFor(null)).toBe('stopped');
  });
});

describe('skip limit', () => {
  const engine = (): PlayerEngine => {
    const noop = async () => undefined;
    return {
      setup: noop,
      setQueue: noop,
      rebuildAround: noop,
      add: noop,
      remove: noop,
      move: noop,
      replace: noop,
      skipTo: noop,
      play: noop,
      pause: noop,
      seekTo: noop,
      setRepeat: noop,
      reset: noop,
      subscribe: () => () => undefined,
    };
  };
  const tracks = TRACKS.slice(0, 4).map((t) => ({ ...t, url: `https://cdn.test/${t.id}` }));

  it('asks the server (stream ?skip=1) on user skip and blocks with retry time on 429 SKIP_LIMIT_REACHED', async () => {
    const asked: string[] = [];
    let deny = false;
    const authorize = createSkipAuthorizer(async (id, o) => {
      asked.push(`${id}:${o.skip}`);
      if (deny)
        throw new ApiError(429, 'SKIP_LIMIT_REACHED', 'limit', { retryAfterSec: 600, limit: 6 });
    });
    const store = createPlayerStore({ engine: engine(), authorizeSkip: authorize });
    await store.getState().playQueue(tracks, 0);
    expect(await store.getState().next({ userInitiated: true })).toBe(true);
    expect(store.getState()).toMatchObject({ index: 1, lastTransition: 'skip' });
    expect(asked).toEqual([`${tracks[1]!.id}:true`]);
    deny = true;
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    expect(store.getState().index).toBe(1);
    expect(store.getState().skipDenied).toMatchObject({ retryAfterSec: 600 });
    expect(store.getState().skipLimit).toBe(6);
    // Avtomatik o'tish (trek tugadi) limitga ta'sir qilmaydi va serverga so'ramaydi.
    expect(await store.getState().next()).toBe(true);
    expect(store.getState().lastTransition).toBe('auto');
    expect(asked).toHaveLength(2);
  });

  it('fails open on network errors', async () => {
    const authorize = createSkipAuthorizer(async () => {
      throw new ApiError(0, 'NETWORK_ERROR', 'offline');
    });
    expect(await authorize({ ...tracks[0]!, key: 'k' })).toEqual({ ok: true });
  });

  it('local limit blocks before asking the server', async () => {
    let asked = 0;
    let now = 0;
    const store = createPlayerStore({
      engine: engine(),
      now: () => now,
      authorizeSkip: async () => (asked++, { ok: true }),
    });
    store.getState().setSkipLimit(1);
    await store.getState().playQueue(tracks, 0);
    expect(await store.getState().next({ userInitiated: true })).toBe(true);
    now += 1000;
    expect(await store.getState().next({ userInitiated: true })).toBe(false);
    expect(asked).toBe(1);
    expect(store.getState().skipDenied?.retryAfterSec).toBe(3599);
    expect(skipLimitRetryMinutes({ retryAfterSec: 3599 })).toBe(60);
  });
});

describe('client config contracts', () => {
  it('flags fall back to registry defaults; explicit false wins', () => {
    expect(resolveListenerFlag({}, 'listener.charts')).toBe(true);
    expect(resolveListenerFlag({ 'listener.charts': false }, 'listener.charts')).toBe(false);
    expect(resolveListenerFlag(null, 'listener.lyrics')).toBe(true);
  });
  it('public settings tolerate missing / malformed keys', () => {
    const s = clientPublicSettingsSchema.parse({
      free_skip_limit_per_hour: 'x',
      maintenance_mode: { enabled: true, message: { ru: 'Работы' } },
      extra: 1,
    });
    expect(s.free_skip_limit_per_hour).toBe(0);
    expect(s.min_play_seconds).toBe(30);
    expect(maintenanceMessage(s, 'ru')).toBe('Работы');
    expect(maintenanceMessage(s, 'en')).toBe('Работы');
    expect(maintenanceMessage({ maintenance_mode: { enabled: false } }, 'ru')).toBeNull();
  });
  it('app update decision', () => {
    expect(appUpdateState(null)).toBe('none');
    expect(
      appUpdateState({ updateRequired: true, updateAvailable: true, forceUpdate: false }),
    ).toBe('force');
    expect(
      appUpdateState({ updateRequired: false, updateAvailable: true, forceUpdate: true }),
    ).toBe('force');
    expect(
      appUpdateState({ updateRequired: false, updateAvailable: true, forceUpdate: false }),
    ).toBe('soft');
    expect(
      appUpdateState({ updateRequired: false, updateAvailable: false, forceUpdate: true }),
    ).toBe('none');
  });
});

describe('mock API (listener routes) speaks the real contracts', () => {
  const tokens = (): TokenStore => {
    let v: StoredTokens | null = null;
    return {
      get: async () => v,
      set: async (t) => void (v = t),
      clear: async () => void (v = null),
    };
  };

  it('charts, genre, moods, flags, settings, app-version, plays → history, skip limit', async () => {
    const srv = createMockServer({
      listener: { skipLimit: 2, appUpdate: 'force', flagsOff: ['listener.moods'] },
    });
    const c = createApiClient({ transport: srv.transport, tokenStore: tokens() });
    const login = (await c.post('/auth/phone/verify', {
      phone: '+998901234567',
      code: '123456',
    })) as { tokens: { accessToken: string; refreshToken: string; expiresIn: number } };
    await c.setTokens(login.tokens);

    expect(clientChartSchema.parse(await c.get('/charts/weekly')).items.length).toBeGreaterThan(5);
    expect(
      clientGenreDetailSchema.parse(await c.get('/genres/milliy-pop')).topTracks.length,
    ).toBeGreaterThan(0);
    const moods = (await c.get('/moods')) as { id: string }[];
    expect(
      clientMoodDetailSchema.parse(await c.get(`/moods/${moods[0]!.id}`)).tracks.length,
    ).toBeGreaterThan(0);
    expect(clientFlagsSchema.parse(await c.get('/flags')).flags['listener.moods']).toBe(false);
    expect(
      clientPublicSettingsSchema.parse(await c.get('/settings/public')).free_skip_limit_per_hour,
    ).toBe(2);
    expect(appUpdateState((await c.get('/app-version?platform=ios&version=0.1.0')) as never)).toBe(
      'force',
    );

    const e = {
      clientEventId: uuid(),
      trackId: T1.id,
      occurredAt: new Date().toISOString(),
      durationListenedMs: 40_000,
      source: 'other',
      skipped: false,
      isOffline: false,
    };
    expect(await c.post('/plays', { events: [e, e] }, { auth: 'required' })).toMatchObject({
      accepted: 1,
      duplicates: 1,
    });
    const hist = (await c.get('/me/history', { auth: 'required' })) as {
      items: { track: { id: string } }[];
    };
    expect(hist.items[0]!.track.id).toBe(T1.id);
    await c.del('/me/history', { auth: 'required' });
    expect(
      ((await c.get('/me/history', { auth: 'required' })) as { items: unknown[] }).items,
    ).toEqual([]);

    await c.get(`/tracks/${T1.id}/stream?skip=1`, { auth: 'required' });
    await c.get(`/tracks/${T1.id}/stream?skip=1`, { auth: 'required' });
    await expect(
      c.get(`/tracks/${T1.id}/stream?skip=1`, { auth: 'required' }),
    ).rejects.toMatchObject({ code: 'SKIP_LIMIT_REACHED', statusCode: 429 });
    // Oddiy (skip emas) so'rov limitga bog'liq emas.
    await expect(c.get(`/tracks/${T1.id}/stream`, { auth: 'required' })).resolves.toBeTruthy();
  });
});

describe('listener i18n namespace', () => {
  it('all 4 locales have the same keys and params; Cyrillic has no Latin Uzbek', () => {
    const issues = compareCatalogs(
      lUzLatn,
      { 'uz-Cyrl': lUzCyrl, ru: lRu, en: lEn },
      {
        i18nextPlurals: true,
        allowLatin: [
          'Premium',
          'ZoʻrNavo',
          'App Store',
          'Google Play',
          'App',
          'Store',
          'Google',
          'Play',
        ],
      },
    );
    expect(issues).toEqual([]);
  });
});
