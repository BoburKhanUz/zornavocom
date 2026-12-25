/**
 * Ro'yxat sahifalari keshi (W21): janr, kayfiyat, tahririy to'plam va chart sahifalari takedown/tiklashdan keyin
 * DARHOL yangilanadi (TTL 5-10 daqiqani kutmasdan), invalidatsiya obyekt bo'yicha (boshqa janr keshi tegilmaydi).
 * Albom takedown'i uning treklarini ham qidiruv indeksidan o'chiradi (search-index `delete` vazifasi).
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { SearchIndexJob } from '@zornavo/shared';
import { DiscoveryJobsService } from '../src/discovery/discovery-jobs.service';
import { addDays, lastCompletePeriod } from '../src/charts/chart-period';
import { CatalogInvalidationService } from '../src/discovery/common/catalog-invalidation.service';
import { type SearchIndexProducer } from '../src/search/search-index.producer';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { makeUser, seedCatalog, seedDailyStats, type Catalog } from './discovery-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("Ro'yxat keshlari: janr/kayfiyat/to'plam/chart takedown'dan keyin darhol yangilanadi", () => {
  let app: NestFastifyApplication;
  let raw: Inject;
  let fx: AdminFixture;
  let cat: Staff;
  let c: Catalog;
  let ipSeq = 0;
  const http: Inject = (opts) =>
    raw({ remoteAddress: `10.77.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`, ...opts });
  const jobs: SearchIndexJob[] = [];

  before(async () => {
    await flushRedis();
    app = await bootApp();
    raw = injector(app);
    fx = new AdminFixture(app, raw);
    await resetDb(fx.prisma);
    cat = await fx.staff('+998903000971', 'catalog.read', 'catalog.write', 'moderation.takedown');
    const owner = await makeUser(app, 'Egasi');
    c = await seedCatalog(app, owner.id);
    // Haftalik chart: t1, t2, t3.
    const cur = lastCompletePeriod('weekly');
    await seedDailyStats(app, [
      { date: cur.start, trackId: c.t1, plays: 100, byCountry: { UZ: 100 } },
      { date: addDays(cur.start, 1), trackId: c.t2, plays: 50, byCountry: { UZ: 50 } },
      { date: addDays(cur.start, 1), trackId: c.extra[0]!, plays: 30, byCountry: { UZ: 30 } },
    ]);
    await app.get(DiscoveryJobsService).run({ type: 'charts.build', period: 'weekly' });
    // Qidiruv navbatiga qo'yilgan vazifalarni yozib boramiz.
    // CatalogInvalidationService ishlatadigan aynan o'sha producer (modullarda alohida instansiyalar bo'lishi mumkin).
    const producer = (
      app.get(CatalogInvalidationService) as unknown as { search: SearchIndexProducer }
    ).search;
    const orig = producer.enqueue.bind(producer);
    producer.enqueue = async (job: SearchIndexJob) => {
      jobs.push(job);
      await orig(job);
    };
  });

  after(async () => {
    await app.close();
  });

  const trackIds = (xs: { id: string }[]) => xs.map((x) => x.id);
  const genre = async (slug: string) =>
    (await http({ method: 'GET', url: `/genres/${slug}` })).json();
  const mood = async (slug: string) =>
    (await http({ method: 'GET', url: `/moods/${slug}` })).json();
  const chart = async () =>
    (await http({ method: 'GET', url: '/charts/weekly' }))
      .json()
      .items.map((i: { track?: { id: string } }) => i.track?.id);
  const chartList = async () =>
    (await http({ method: 'GET', url: '/charts' }))
      .json()
      .charts.find(
        (x: { period: string; country: string | null; genre: unknown }) =>
          x.period === 'weekly' && !x.country && !x.genre,
      )
      .top.map((t: { id: string }) => t.id);
  const editorialPage = async () =>
    (await http({ method: 'GET', url: `/playlists/${c.editorial}` }))
      .json()
      .items.map((i: { track: { id: string } }) => i.track.id);

  it("trek takedown: janr, kayfiyat, chart, chartlar ro'yxati va tahririy pleylist darhol; boshqa janr keshi saqlanadi", async () => {
    // Keshlarni isitamiz.
    expect(trackIds((await genre('pop')).topTracks)).toContain(c.t1);
    expect(trackIds((await mood('chill')).tracks)).toContain(c.t1);
    expect(await chart()).toContain(c.t1);
    expect(await chartList()).toContain(c.t1);
    expect(await editorialPage()).toContain(c.t1);
    const rapBefore = await genre('rap');
    // Obyekt bo'yicha invalidatsiya isboti: rap janri nomini DB'da chetlab o'zgartiramiz — kesh saqlanib qolishi kerak.
    await fx.prisma.genre.update({
      where: { id: c.genreRap },
      data: { nameI18n: { 'uz-Latn': 'Bypass', 'uz-Cyrl': 'Bypass', ru: 'Bypass', en: 'Bypass' } },
    });

    const down = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${c.t1}`,
      headers: bearer(cat.at),
      payload: { status: 'taken_down', takedownReason: 'policy_violation' },
    });
    expect(down.statusCode).toBe(200);

    expect(trackIds((await genre('pop')).topTracks)).not.toContain(c.t1);
    expect(trackIds((await mood('chill')).tracks)).not.toContain(c.t1);
    expect(await chart()).not.toContain(c.t1);
    expect(await chartList()).not.toContain(c.t1);
    expect(await editorialPage()).not.toContain(c.t1);
    // Rap janri (takedown'ga aloqasi yo'q) — keshdan, eski nom bilan.
    expect((await genre('rap')).name).toBe(rapBefore.name);

    // Tiklash ham darhol.
    const back = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${c.t1}`,
      headers: bearer(cat.at),
      payload: { status: 'published' },
    });
    expect(back.statusCode).toBe(200);
    expect(trackIds((await genre('pop')).topTracks)).toContain(c.t1);
    expect(trackIds((await mood('chill')).tracks)).toContain(c.t1);
    expect(await chart()).toContain(c.t1);
    expect(await editorialPage()).toContain(c.t1);
  });

  it("albom takedown: janr sahifasidagi albom va treklar darhol yo'qoladi, treklari qidiruv indeksidan o'chiriladi", async () => {
    const g0 = await genre('pop');
    expect(trackIds(g0.newReleases)).toContain(c.albumA);
    expect(await chart()).toContain(c.extra[0]);
    const albumTracks = (
      await fx.prisma.releaseTrack.findMany({
        where: { albumId: c.albumA },
        select: { trackId: true },
      })
    ).map((r) => r.trackId);
    expect(albumTracks).toEqual(expect.arrayContaining([c.t1, c.extra[0], c.extra[1]]));
    jobs.length = 0;

    const down = await http({
      method: 'PATCH',
      url: `/admin/catalog/albums/${c.albumA}`,
      headers: bearer(cat.at),
      payload: { status: 'taken_down', takedownReason: 'policy_violation' },
    });
    expect(down.statusCode).toBe(200);

    const g1 = await genre('pop');
    expect(trackIds(g1.newReleases)).not.toContain(c.albumA);
    expect(trackIds(g1.topTracks)).not.toContain(c.extra[0]);
    expect(await chart()).not.toContain(c.extra[0]);
    expect(await editorialPage()).not.toContain(c.t1);

    const deletedTracks = jobs
      .filter((j) => j.op === 'delete' && j.entity === 'track')
      .flatMap((j) => ('ids' in j ? j.ids : []));
    expect(deletedTracks).toEqual(expect.arrayContaining(albumTracks));
    expect(
      jobs.some(
        (j) => j.op === 'delete' && j.entity === 'album' && 'ids' in j && j.ids.includes(c.albumA),
      ),
    ).toBe(true);

    // Albom tiklanganda treklari qayta indekslanadi.
    jobs.length = 0;
    const back = await http({
      method: 'PATCH',
      url: `/admin/catalog/albums/${c.albumA}`,
      headers: bearer(cat.at),
      payload: { status: 'published' },
    });
    expect(back.statusCode).toBe(200);
    expect(trackIds((await genre('pop')).newReleases)).toContain(c.albumA);
    const upserted = jobs
      .filter((j) => j.op === 'upsert' && j.entity === 'track')
      .flatMap((j) => ('ids' in j ? j.ids : []));
    expect(upserted).toEqual(expect.arrayContaining(albumTracks));
  });

  it("tahririy to'plam yashirilsa: janr/kayfiyat sahifalari va to'plamlar ro'yxati darhol", async () => {
    const list0 = (await http({ method: 'GET', url: '/collections?genre=pop' })).json();
    expect(list0.items.map((p: { id: string }) => p.id)).toContain(c.editorial);
    expect((await mood('chill')).playlists.map((p: { id: string }) => p.id)).toContain(c.editorial);
    expect((await genre('pop')).playlists.map((p: { id: string }) => p.id)).toContain(c.editorial);
    await fx.prisma.playlist.update({
      where: { id: c.editorial },
      data: { editorialStatus: 'draft' },
    });
    // Tahririy holat o'zgarishi admin modulida `searchIndex(..., reason: 'editorial')` orqali shu ilgakka keladi.
    await app
      .get(CatalogInvalidationService)
      .changed({ playlists: [c.editorial] }, { visibility: true, index: 'delete' });
    expect(
      (await http({ method: 'GET', url: '/collections?genre=pop' }))
        .json()
        .items.map((p: { id: string }) => p.id),
    ).not.toContain(c.editorial);
    expect((await mood('chill')).playlists.map((p: { id: string }) => p.id)).not.toContain(
      c.editorial,
    );
    expect((await genre('pop')).playlists.map((p: { id: string }) => p.id)).not.toContain(
      c.editorial,
    );
  });
});
