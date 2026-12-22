/**
 * Meilisearch bilan qidiruv (haqiqiy Meili kerak: TEST_MEILI_URL=http://127.0.0.1:7700 TEST_MEILI_KEY=...).
 * Berilmasa — o'tkazib yuboriladi (pg_trgm zaxirasi discovery.e2e-spec.ts da sinaladi).
 */
import { MEILI_AVAILABLE } from './meili-env';
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { searchResultSchema } from '@zornavo/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { MeiliClient } from '../src/search/meili.client';
import { SearchIndexService } from '../src/search/search-index.service';
import { DiscoveryJobsService } from '../src/discovery/discovery-jobs.service';
import { bearer, grantPermissions, makeUser, seedCatalog, type Catalog } from './discovery-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Qidiruv: Meilisearch', { skip: !MEILI_AVAILABLE && 'TEST_MEILI_URL berilmagan' }, () => {
  let app: NestFastifyApplication;
  let raw: Inject;
  let prisma: PrismaService;
  let c: Catalog;
  let kid: { id: string; token: string };
  let remix: string;
  let ip = 0;
  const http: Inject = (opts) => raw({ remoteAddress: `10.67.0.${(++ip % 250) + 1}`, ...opts });
  const search = async (qs: string, headers: Record<string, string> = {}) => {
    const r = await http({ method: 'GET', url: `/search?${qs}`, headers });
    expect(r.statusCode).toBe(200);
    return searchResultSchema.parse(r.json());
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    raw = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    const owner = await makeUser(app, 'Owner');
    kid = await makeUser(app, 'Kid', { hideExplicit: true });
    c = await seedCatalog(app, owner.id);
    const r = await prisma.track.create({
      data: {
        slug: 'yor-remix',
        title: 'Yor-yor',
        version: 'Remix',
        durationMs: 200_000,
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: c.yulduz,
        artists: { create: { artistId: c.yulduz, role: 'primary' } },
      },
    });
    remix = r.id;
    const result = await app.get(SearchIndexService).reindexAll();
    expect(result.track).toBeGreaterThanOrEqual(10);
  });

  after(async () => {
    const meili = app.get(MeiliClient);
    for (const name of ['tracks', 'albums', 'artists', 'playlists']) await meili.deleteIndex(meili.index(name)).catch(() => undefined);
    await app.close();
  });

  it('artist — eng yaxshi natija; xatoli yozilish (typo) va kirill', async () => {
    const s = await search('q=shahzoda');
    expect(s.engine).toBe('meili');
    expect(s.topResult).toMatchObject({ type: 'artist' });
    expect(s.artists[0].id).toBe(c.shahzoda);
    const typo = await search('q=shahzda');
    expect(typo.artists[0]?.id).toBe(c.shahzoda);
    const cyr = await search(`q=${encodeURIComponent('Шаҳзода')}`);
    expect(cyr.artists[0]?.id).toBe(c.shahzoda);
    const cyrTrack = await search(`q=${encodeURIComponent('Ўзбегим')}&type=track`);
    expect(cyrTrack.tracks[0]?.id).toBe(c.t1);
  });

  it('tutuq belgisi variantlari, sinonimlar, mashhurlik tartibi', async () => {
    for (const q of ["o'zbegim", 'oʻzbegim', 'o‘zbegim', 'ozbegim']) {
      const s = await search(`q=${encodeURIComponent(q)}&type=track`);
      expect(s.tracks[0]?.id).toBe(c.t1);
    }
    const syn = await search('q=remiks&type=track');
    expect(syn.tracks.map((t) => t.id)).toContain(remix);
    const pop = await search('q=shahzoda&type=track&limit=3');
    expect(pop.tracks[0].id).toBe(c.t1); // play_count eng katta
  });

  it('filtrlar: explicit, janr, hudud va reliz vaqti (DB tekshiruvi), sahifalash', async () => {
    expect((await search('q=kocha&type=track')).tracks.map((t) => t.id)).toContain(c.t3);
    expect((await search('q=kocha&type=track&explicit=false')).tracks.map((t) => t.id)).not.toContain(c.t3);
    expect((await search('q=kocha&type=track', bearer(kid.token))).tracks.map((t) => t.id)).not.toContain(c.t3);
    expect((await search('q=birga&type=track&genre=pop')).tracks).toEqual([]);
    expect((await search('q=birga&type=track&genre=rap')).tracks.map((t) => t.id)).toEqual([c.t4]);
    expect((await search('q=faqat')).tracks).toEqual([]); // faqat KZ
    expect((await search('q=ertangi')).tracks).toEqual([]); // reliz vaqti kelmagan
    expect((await search('q=qoralama')).tracks).toEqual([]); // indeksga kirmagan
    const p1 = await search('q=shahzoda&type=track&limit=2');
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await search(`q=shahzoda&type=track&limit=2&cursor=${p1.nextCursor}`);
    expect(p2.tracks.length).toBeGreaterThan(0);
    expect(p2.tracks.some((t) => p1.tracks.some((x) => x.id === t.id))).toBe(false);
  });

  it('indeks sinxronlash vazifalari: upsert (yangi/takedown), delete; noto\'g\'ri payload rad etiladi', async () => {
    const jobs = app.get(DiscoveryJobsService);
    const index = app.get(SearchIndexService);
    const meili = app.get(MeiliClient);
    const t = await prisma.track.create({
      data: { slug: 'yangi-hit', title: 'Bahor nafasi', durationMs: 1000, status: 'published', publishedAt: new Date(), rightsHolderType: 'artist', ownerArtistId: c.yulduz, artists: { create: { artistId: c.yulduz } } },
    });
    expect(await jobs.handle('search-index', { op: 'upsert', entity: 'track', ids: [t.id] })).toEqual({ indexed: 1, removed: 0 });
    await index.upsert('track', [t.id], true);
    expect((await search('q=bahor&type=track')).tracks.map((x) => x.id)).toEqual([t.id]);
    await prisma.track.update({ where: { id: t.id }, data: { status: 'taken_down' } });
    expect(await index.upsert('track', [t.id], true)).toEqual({ indexed: 0, removed: 1 });
    expect((await search('q=bahor&type=track')).tracks).toEqual([]);
    await index.remove('artist', [c.rapper], true);
    expect((await search('q=rapper&type=artist')).artists).toEqual([]);
    await expect(jobs.handle('search-index', { op: 'upsert', entity: 'video', ids: [t.id] })).rejects.toThrow();
    expect(await meili.health()).toBe(true);
  });

  it('Meili xatosi — pg_trgm zaxirasiga o\'tadi', async () => {
    const meili = app.get(MeiliClient);
    const orig = meili.multiSearch.bind(meili);
    meili.multiSearch = async () => {
      throw new Error('down');
    };
    try {
      const s = await search('q=shahzoda');
      expect(s.engine).toBe('db');
      expect(s.artists[0].id).toBe(c.shahzoda);
    } finally {
      meili.multiSearch = orig;
    }
  });

  it('admin reindeks endpointi (ruxsat bilan, 202)', async () => {
    const staff = await makeUser(app, 'Staff', { roles: ['listener', 'staff'], mfa: true });
    await grantPermissions(app, staff.id, ['catalog.read', 'catalog.write']);
    expect((await http({ method: 'GET', url: '/admin/search/status', headers: bearer(staff.token) })).json()).toMatchObject({ enabled: true, healthy: true });
    const r = await http({ method: 'POST', url: '/admin/search/reindex', headers: bearer(staff.token), payload: { entity: 'playlist' } });
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual({ started: true, entity: 'playlist' });
    // Fondagi reindeks tugashini kutamiz (keyingi testlar/after indekslarni o'chiradi).
    await app.get(SearchIndexService).reindex('playlist');
  });
});
