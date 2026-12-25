/**
 * Meilisearch bilan qidiruv (haqiqiy Meili kerak: TEST_MEILI_URL=http://127.0.0.1:7700 TEST_MEILI_KEY=...).
 * Berilmasa — o'tkazib yuboriladi (pg_trgm zaxirasi discovery.e2e-spec.ts da sinaladi).
 */
import { MEILI_AVAILABLE } from './meili-env';
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DISCOVERY_CACHE_TAGS, searchResultSchema } from '@zornavo/shared';
import { DiscoveryCacheService } from '../src/discovery/common/discovery-cache.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { MeiliClient } from '../src/search/meili.client';
import { SearchIndexService } from '../src/search/search-index.service';
import { DiscoveryJobsService } from '../src/discovery/discovery-jobs.service';
import {
  bearer,
  grantPermissions,
  makeUser,
  seedCatalog,
  type Catalog,
} from './discovery-fixtures';
import { JobQueueService } from '../src/admin/common/job-queue.service';
import { seedVideos, type VideoCatalog } from './video-search-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Qidiruv: Meilisearch', { skip: !MEILI_AVAILABLE && 'TEST_MEILI_URL berilmagan' }, () => {
  let app: NestFastifyApplication;
  let raw: Inject;
  let prisma: PrismaService;
  let c: Catalog;
  let kid: { id: string; token: string };
  let remix: string;
  let v: VideoCatalog;
  let ip = 0;
  const http: Inject = (opts) => raw({ remoteAddress: `10.67.0.${(++ip % 250) + 1}`, ...opts });
  const search = async (qs: string, headers: Record<string, string> = {}) => {
    const r = await http({ method: 'GET', url: `/search?${qs}`, headers });
    expect(r.statusCode).toBe(200);
    return searchResultSchema.parse(r.json());
  };
  /**
   * Natijalar keshi (`search` tegi, 60 s): ishlab chiqarishda katalog o'zgarishi (`CatalogInvalidationService`) tegni
   * almashtiradi; bu yerda indeks to'g'ridan-to'g'ri o'zgartiriladi — keshni qo'lda bekor qilamiz.
   */
  const bust = () => app.get(DiscoveryCacheService).invalidate([DISCOVERY_CACHE_TAGS.search]);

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
    v = await seedVideos(prisma, c);
    const result = await app.get(SearchIndexService).reindexAll();
    expect(result.track).toBeGreaterThanOrEqual(10);
    expect(result.video).toBe(5); // qoralama indeksga kirmaydi
  });

  after(async () => {
    const meili = app.get(MeiliClient);
    for (const name of ['tracks', 'albums', 'artists', 'playlists', 'videos'])
      await meili.deleteIndex(meili.index(name)).catch(() => undefined);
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
    expect(
      (await search('q=kocha&type=track&explicit=false')).tracks.map((t) => t.id),
    ).not.toContain(c.t3);
    expect(
      (await search('q=kocha&type=track', bearer(kid.token))).tracks.map((t) => t.id),
    ).not.toContain(c.t3);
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

  it("indeks sinxronlash vazifalari: upsert (yangi/takedown), delete; noto'g'ri payload rad etiladi", async () => {
    const jobs = app.get(DiscoveryJobsService);
    const index = app.get(SearchIndexService);
    const meili = app.get(MeiliClient);
    const t = await prisma.track.create({
      data: {
        slug: 'yangi-hit',
        title: 'Bahor nafasi',
        durationMs: 1000,
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: c.yulduz,
        artists: { create: { artistId: c.yulduz } },
      },
    });
    expect(
      await jobs.handle('search-index', { op: 'upsert', entity: 'track', ids: [t.id] }),
    ).toEqual({ indexed: 1, removed: 0 });
    await index.upsert('track', [t.id], true);
    expect((await search('q=bahor&type=track')).tracks.map((x) => x.id)).toEqual([t.id]);
    await prisma.track.update({ where: { id: t.id }, data: { status: 'taken_down' } });
    expect(await index.upsert('track', [t.id], true)).toEqual({ indexed: 0, removed: 1 });
    await bust();
    expect((await search('q=bahor&type=track')).tracks).toEqual([]);
    await index.remove('artist', [c.rapper], true);
    await bust();
    expect((await search('q=rapper&type=artist')).artists).toEqual([]);
    await expect(
      jobs.handle('search-index', { op: 'upsert', entity: 'label', ids: [t.id] }),
    ).rejects.toThrow();
    expect(await meili.health()).toBe(true);
  });

  it("klip/videolar (W34): bo'lim, typo/kirill, explicit, hudud va reliz vaqti (DB tekshiruvi), sahifalash", async () => {
    const ids = (s: { videos: { id: string }[] }) => s.videos.map((x) => x.id);
    const klip = await search('q=klip&type=video');
    expect(klip.engine).toBe('meili');
    expect(ids(klip)).toEqual(expect.arrayContaining([v.clip, v.explicit]));
    for (const hidden of [v.kz, v.draft, v.future]) expect(ids(klip)).not.toContain(hidden);
    expect(ids(await search('q=klip&type=video&explicit=false'))).not.toContain(v.explicit);
    expect(ids(await search('q=klip&type=video', bearer(kid.token)))).not.toContain(v.explicit);
    const all = await search('q=shahzoda');
    expect(ids(all)).toEqual(expect.arrayContaining([v.clip, v.live]));
    expect(ids(all)[0]).toBe(v.clip); // ko'rishlar soni ko'p
    expect(ids(await search('q=shahzda&type=video'))).toContain(v.live); // typo
    expect(ids(await search(`q=${encodeURIComponent('Ўзбегим')}&type=video`))[0]).toBe(v.clip);
    expect(ids(await search(`q=${encodeURIComponent('Жонли ижро')}&type=video`))[0]).toBe(v.live);
    expect((await search('q=shahzoda&genre=rap')).videos).toEqual([]);
    const p1 = await search('q=shahzoda&type=video&limit=1');
    expect(p1.videos).toHaveLength(1);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await search(`q=shahzoda&type=video&limit=1&cursor=${p1.nextCursor}`);
    expect(ids(p2)).not.toContain(p1.videos[0].id);
  });

  it("klip/videolar indeksi hayot sikli: e'lon (moderatsiya/admin) → indeks, takedown → o'chadi, tiklash → qaytadi", async () => {
    const index = app.get(SearchIndexService);
    const jobs = app.get(JobQueueService);
    const ids = async () => (await search('q=bahoriy&type=video')).videos.map((x) => x.id);
    const nv = await prisma.video.create({
      data: {
        slug: 'bahoriy-klip',
        title: 'Bahoriy kuy',
        source: 'youtube',
        youtubeVideoId: 'bahor00001',
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: c.yulduz,
        artists: { create: { artistId: c.yulduz } },
      },
    });
    // Admin/moderatsiya yo'li `JobQueueService.searchIndex` → `search-index` navbati; worker o'rniga shu yerda bajaramiz.
    await jobs.searchIndex({
      op: 'upsert',
      entityType: 'video',
      entityIds: [nv.id],
      reason: 'moderation',
    });
    expect(await index.upsert('video', [nv.id], true)).toEqual({ indexed: 1, removed: 0 });
    expect(await ids()).toEqual([nv.id]);
    await prisma.video.update({
      where: { id: nv.id },
      data: { status: 'taken_down', takenDownAt: new Date() },
    });
    // Takedown yo'li: `delete` → indeksdan o'chadi va `search` keshi bekor qilinadi (CatalogInvalidationService).
    await jobs.searchIndex({
      op: 'delete',
      entityType: 'video',
      entityIds: [nv.id],
      reason: 'takedown',
    });
    expect(await index.upsert('video', [nv.id], true)).toEqual({ indexed: 0, removed: 1 });
    expect(await ids()).toEqual([]);
    await prisma.video.update({
      where: { id: nv.id },
      data: { status: 'published', takenDownAt: null, title: 'Bahoriy kuy (yangi)' },
    });
    await index.upsert('video', [nv.id], true);
    await bust();
    expect((await search('q=bahoriy&type=video')).videos[0]).toMatchObject({
      id: nv.id,
      title: 'Bahoriy kuy (yangi)',
    });
    await index.remove('video', [nv.id], true);
    await bust();
    expect(await ids()).toEqual([]);
  });

  it("Meili xatosi — pg_trgm zaxirasiga o'tadi", async () => {
    const meili = app.get(MeiliClient);
    const orig = meili.multiSearch.bind(meili);
    meili.multiSearch = async () => {
      throw new Error('down');
    };
    await bust();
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
    expect(
      (
        await http({ method: 'GET', url: '/admin/search/status', headers: bearer(staff.token) })
      ).json(),
    ).toMatchObject({ enabled: true, healthy: true });
    const r = await http({
      method: 'POST',
      url: '/admin/search/reindex',
      headers: bearer(staff.token),
      payload: { entity: 'playlist' },
    });
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual({ started: true, entity: 'playlist' });
    // Fondagi reindeks tugashini kutamiz (keyingi testlar/after indekslarni o'chiradi).
    await app.get(SearchIndexService).reindex('playlist');
  });
});
