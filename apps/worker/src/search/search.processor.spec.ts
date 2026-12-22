import pino from 'pino';
import { MeiliClient } from './meili.client';
import { SearchProcessor } from './search.processor';

const ctx = { job: {} as never, log: pino({ level: 'silent' }), workDir: async () => '/tmp' };

function fakeMeili() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const indexes = new Set<string>();
  const client = new MeiliClient({ get: (k: string) => ({ MEILI_URL: 'http://meili.test', MEILI_MASTER_KEY: 'k' })[k] } as never);
  let task = 0;
  client.fetchFn = (async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer k');
    if (path.startsWith('/tasks/')) return new Response(JSON.stringify({ status: 'succeeded' }), { status: 200 });
    if (method === 'GET' && path.startsWith('/indexes/')) {
      return indexes.has(path.split('/')[2]) ? new Response('{}', { status: 200 }) : new Response(JSON.stringify({ code: 'index_not_found' }), { status: 404 });
    }
    if (method === 'POST' && path === '/indexes') indexes.add((JSON.parse(String(init.body)) as { uid: string }).uid);
    return new Response(JSON.stringify({ taskUid: ++task }), { status: 202 });
  }) as never;
  return { client, calls };
}

const track = (id: string) => ({
  id, slug: id, title: `T ${id}`, titleI18n: { 'uz-Cyrl': 'Т' }, version: null, isrc: 'UZ0001', durationMs: 1000, explicit: false, language: 'uz', genreId: null,
  playCount: 5n, publishedAt: new Date('2026-01-01T00:00:00Z'), cover: null, artists: [{ artist: { id: 'a1', name: 'Sevara' } }], releaseTracks: [],
});

describe('SearchProcessor', () => {
  const metrics = { searchDocuments: { inc: jest.fn() } };
  it('index-entity: ko\'rinadigan obyekt upsert, ko\'rinmaydigan — o\'chirish', async () => {
    const { client, calls } = fakeMeili();
    const prisma = { track: { findMany: jest.fn().mockResolvedValueOnce([track('t1')]).mockResolvedValueOnce([]) } };
    const p = new SearchProcessor(prisma as never, client, metrics as never, {} as never);
    await expect(p.indexEntity({ entityType: 'track', entityId: 't1', op: 'upsert' })).resolves.toEqual({ upserted: 1, deleted: 0 });
    const add = calls.find((c) => c.path === '/indexes/tracks/documents');
    expect(add?.body).toEqual([expect.objectContaining({ id: 't1', title: 'T t1', titleAlt: ['Т'], artists: ['Sevara'], artistIds: ['a1'], playCount: 5, publishedAt: 1767225600 })]);
    // ko'rinish sharti so'rovda
    expect(prisma.track.findMany.mock.calls[0][0].where).toMatchObject({ status: 'published', deletedAt: null, takenDownAt: null });

    await expect(p.indexEntity({ entityType: 'track', entityId: 't2', op: 'upsert' })).resolves.toEqual({ upserted: 0, deleted: 1 });
    expect(calls.find((c) => c.path === '/indexes/tracks/documents/delete-batch')?.body).toEqual(['t2']);
  });

  it('sync-changed: birinchi ishga tushishda indeks + to\'liq yozish, keyin kursor bo\'yicha', async () => {
    const { client, calls } = fakeMeili();
    const store = new Map<string, string>();
    const redis = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => void store.set(k, v) };
    const empty = { findMany: jest.fn().mockResolvedValue([]) };
    const prisma = {
      track: { findMany: jest.fn().mockImplementation(async (a: { select: Record<string, unknown> }) => (Object.keys(a.select).length === 1 ? [{ id: 't1' }] : [track('t1')])) },
      album: empty, artist: empty, playlist: empty, label: empty, video: empty,
    };
    const p = new SearchProcessor(prisma as never, client, metrics as never, redis as never);
    const r1 = await p.syncChanged(ctx);
    expect(r1).toMatchObject({ track: 1, album: 0 });
    expect(calls.some((c) => c.method === 'POST' && c.path === '/indexes' && (c.body as { uid: string }).uid === 'tracks')).toBe(true);
    expect(calls.some((c) => c.method === 'PATCH' && c.path === '/indexes/tracks/settings')).toBe(true);
    expect(store.get('search:sync:cursor:track')).toBeTruthy();

    prisma.track.findMany.mockReset().mockResolvedValueOnce([{ id: 't9', updatedAt: new Date() }]).mockResolvedValueOnce([track('t9')]);
    const r2 = await p.syncChanged(ctx);
    expect(r2.track).toBe(1);
  });

  it('reindex-all: vaqtinchalik indeks + swap', async () => {
    const { client, calls } = fakeMeili();
    const redis = { set: jest.fn() };
    const prisma = { label: { findMany: jest.fn().mockResolvedValueOnce([{ id: 'l1' }]).mockResolvedValueOnce([{ id: 'l1', slug: 'l', name: 'Sado', verifiedAt: null, countryCode: 'UZ', logo: null }]) } };
    const p = new SearchProcessor(prisma as never, client, metrics as never, redis as never);
    await expect(p.reindexAll({ entityTypes: ['label'] }, ctx)).resolves.toEqual({ label: 1 });
    expect(calls.find((c) => c.path === '/indexes/labels_reindex/documents')).toBeTruthy();
    expect(calls.find((c) => c.path === '/swap-indexes')?.body).toEqual([{ indexes: ['labels', 'labels_reindex'] }]);
    expect(redis.set).toHaveBeenCalledWith('search:sync:cursor:label', expect.any(String));
  });
});
