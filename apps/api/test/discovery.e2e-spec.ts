/**
 * Kashfiyot: bosh sahifa, janr/kayfiyat, to'plamlar, qo'shiq matni, artist qo'shimchalari, qidiruv (pg_trgm
 * zaxirasi — Meilisearch sozlanmagan), so'nggi qidiruvlar, chartlar, tavsiyalar, radio, Discover Weekly.
 * Har guruhda: asosiy oqim + avtorizatsiya/IDOR rad etilishi + validatsiya.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  DISCOVERY_CACHE_TAGS,
  homeFeedSchema,
  searchResultSchema,
  chartSchema,
  collectionDetailSchema,
  genreDetailSchema,
  trackLyricsSchema,
  radioBatchSchema,
  recommendationsSchema,
} from '@zornavo/shared';
import { isoDate, lastCompletePeriod, previousPeriod, addDays } from '../src/charts/chart-period';
import { DiscoveryCacheService } from '../src/discovery/common/discovery-cache.service';
import { DiscoveryJobsService } from '../src/discovery/discovery-jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import { seedVideos } from './video-search-fixtures';
import {
  bearer,
  eventually,
  grantPermissions,
  makeUser,
  seedCatalog,
  seedDailyStats,
  seedPlays,
  type Catalog,
} from './discovery-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Kashfiyot (discovery)', () => {
  let app: NestFastifyApplication;
  let raw: Inject;
  let prisma: PrismaService;
  let c: Catalog;
  let alice: { id: string; token: string }; // oddiy tinglovchi
  let bob: { id: string; token: string }; // shaxsiy pleylist egasi
  let kid: { id: string; token: string }; // hideExplicit
  let ipSeq = 0;
  // Har so'rov alohida IP'dan — IP bo'yicha throttling testlar orasida aralashmasin.
  const http: Inject = (opts) =>
    raw({ remoteAddress: `10.66.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`, ...opts });
  const invalidate = () =>
    app
      .get(DiscoveryCacheService)
      .invalidate(['home', 'catalog', 'charts', 'collections', 'genres']);

  before(async () => {
    await flushRedis();
    app = await bootApp();
    raw = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    alice = await makeUser(app, 'Alice');
    bob = await makeUser(app, 'Bob');
    kid = await makeUser(app, 'Kid', { hideExplicit: true, locale: 'ru' });
    c = await seedCatalog(app, bob.id);
  });

  after(async () => {
    await app.close();
  });

  const allTrackIds = (feed: ReturnType<typeof homeFeedSchema.parse>) => [
    ...feed.trending.map((t) => t.id),
    ...feed.sections.flatMap((s) =>
      s.items.flatMap((i) =>
        i.kind === 'track' ? [i.track.id] : i.kind === 'chart' ? i.chart.top.map((t) => t.id) : [],
      ),
    ),
  ];

  describe('GET /home', () => {
    it("anonim: standart bo'limlar, ko'rinmaydigan kontent yo'q, ommaviy kesh sarlavhalari va 304", async () => {
      const r = await http({ method: 'GET', url: '/home' });
      expect(r.statusCode).toBe(200);
      const feed = homeFeedSchema.parse(r.json());
      expect(feed.locale).toBe('uz-Latn');
      expect(feed.sections.map((s) => s.type)).toEqual(
        expect.arrayContaining([
          'trending',
          'new_releases',
          'editorial_playlists',
          'artists',
          'genres',
          'moods',
        ]),
      );
      expect(feed.sections.find((s) => s.type === 'recommendations')).toBeUndefined();
      const ids = allTrackIds(feed);
      expect(ids).toContain(c.t1);
      for (const hidden of [c.t5, c.t6, c.t7]) expect(ids).not.toContain(hidden);
      expect(feed.newReleases.map((a) => a.id)).not.toContain(c.futureAlbum);
      expect(feed.newReleases.map((a) => a.id)).not.toContain(c.blockedAlbum);
      expect(feed.collections.map((p) => p.id)).toEqual([c.editorial]);
      expect(feed.genres.map((g) => g.slug)).toEqual(['pop', 'rap']);
      expect(feed.genres[0].colors).toEqual(['#ff0000', '#00ff00']);
      expect(String(r.headers['cache-control'])).toMatch(/^public, max-age=60, s-maxage=120/);
      const etag = String(r.headers.etag);
      expect(etag).toMatch(/^W\/"/);
      const again = await http({ method: 'GET', url: '/home', headers: { 'if-none-match': etag } });
      expect(again.statusCode).toBe(304);
    });

    it("Accept-Language bo'yicha til, foydalanuvchi profili tili ustun", async () => {
      const ru = homeFeedSchema.parse(
        (
          await http({
            method: 'GET',
            url: '/home',
            headers: { 'accept-language': 'ru-RU,ru;q=0.9' },
          })
        ).json(),
      );
      expect(ru.locale).toBe('ru');
      expect(ru.sections.find((s) => s.type === 'trending')?.title).toBe('В тренде');
      expect(ru.genres[1].name).toBe('Рэп');
      const kidFeed = homeFeedSchema.parse(
        (
          await http({
            method: 'GET',
            url: '/home',
            headers: { ...bearer(kid.token), 'accept-language': 'en' },
          })
        ).json(),
      );
      expect(kidFeed.locale).toBe('ru');
    });

    it("kirgan foydalanuvchi: private kesh, liked belgisi, explicit filtri, tavsiyalar bo'limi", async () => {
      await prisma.trackLike.create({ data: { userId: alice.id, trackId: c.t1 } });
      const r = await http({ method: 'GET', url: '/home', headers: bearer(alice.token) });
      expect(String(r.headers['cache-control'])).toMatch(/^private/);
      const feed = homeFeedSchema.parse(r.json());
      expect(feed.trending.find((t) => t.id === c.t1)?.liked).toBe(true);
      expect(feed.sections.some((s) => s.type === 'recommendations')).toBe(true);
      const kidFeed = homeFeedSchema.parse(
        (await http({ method: 'GET', url: '/home', headers: bearer(kid.token) })).json(),
      );
      expect(allTrackIds(kidFeed)).not.toContain(c.t3);
      expect(allTrackIds(feed)).toContain(c.t3);
    });

    it('admin tartibi: pozitsiya, til, platforma, oyna; hero banner va premyera', async () => {
      const now = Date.now();
      await prisma.featuredItem.createMany({
        data: [
          {
            targetType: 'album',
            targetId: c.albumA,
            slot: 'hero',
            titleI18n: { 'uz-Latn': 'Yangi albom!' },
            startsAt: new Date(now - 3600_000),
          },
          {
            targetType: 'album',
            targetId: c.blockedAlbum,
            slot: 'hero',
            startsAt: new Date(now - 3600_000),
          }, // UZ'da yopiq — ko'rsatilmaydi
          { targetType: 'track', targetId: c.t1, slot: 'hero', startsAt: new Date(now + 3600_000) }, // hali boshlanmagan
          {
            targetType: 'album',
            targetId: c.singleS,
            slot: 'premiere',
            titleI18n: { 'uz-Latn': 'Premyera: Sevgi' },
            subtitleI18n: { 'uz-Latn': 'Bugun' },
            startsAt: new Date(now - 60_000),
          },
        ],
      });
      await prisma.homeLayoutSection.createMany({
        data: [
          {
            type: 'trending',
            position: 2,
            config: { limit: 3 },
            titleI18n: { 'uz-Latn': "Eng zo'rlari" },
          },
          { type: 'hero_banner', position: 1 },
          { type: 'premieres', position: 3 },
          { type: 'genres', position: 4, locale: 'ru' }, // faqat rus tili
          { type: 'artists', position: 5, platforms: ['ios'] }, // faqat iOS
          { type: 'moods', position: 6, endsAt: new Date(now - 1000) }, // muddati tugagan
          {
            type: 'custom',
            position: 7,
            config: { trackIds: [c.t2, c.t5], artistIds: [c.rapper] },
            titleI18n: { 'uz-Latn': 'Muharrir tanlovi' },
          },
          { type: 'new_releases', position: 8, isActive: false },
        ],
      });
      await invalidate();
      const feed = homeFeedSchema.parse((await http({ method: 'GET', url: '/home' })).json());
      expect(feed.sections.map((s) => s.type)).toEqual([
        'hero_banner',
        'trending',
        'premieres',
        'custom',
      ]);
      const hero = feed.sections[0];
      expect(hero.layout).toBe('hero');
      expect(hero.items).toHaveLength(1);
      expect(hero.items[0].kind === 'banner' && hero.items[0].banner.title).toBe('Yangi albom!');
      expect(feed.sections[1].title).toBe("Eng zo'rlari");
      expect(feed.sections[1].items).toHaveLength(3);
      expect(feed.premiere?.album.id).toBe(c.singleS);
      expect(feed.premiere?.tagline).toBe('Premyera: Sevgi');
      expect(feed.premiere?.headline).toBe('Premyera: Sevgi');
      // Klient tartibi: admin bo'limlari, keyin admin umuman qo'shmaganlari; yashirilgani (new_releases) yo'q.
      expect(feed.blocks!.slice(0, 4)).toEqual(
        feed.sections.map((s, i) => ({
          type: s.type,
          sectionId: s.id,
          title: [null, "Eng zo'rlari", null, 'Muharrir tanlovi'][i],
        })),
      );
      const rest = feed.blocks!.slice(4);
      expect(rest.every((b) => b.sectionId === null && b.title === null)).toBe(true);
      expect(rest.map((b) => b.type)).toEqual([
        'recommendations',
        'editorial_playlists',
        'charts',
        'videos',
      ]);
      expect(feed.banners).toHaveLength(1);
      expect(feed.banners[0].subtitle).toBeTruthy();
      const custom = feed.sections[3];
      expect(custom.items.map((i) => i.kind)).toEqual(['track', 'artist']);
      // Moslik maydonlari layoutda bo'lmasa ham to'ldiriladi.
      expect(feed.newReleases.length).toBeGreaterThan(0);
      expect(feed.popularArtists.length).toBeGreaterThan(0);

      const ios = homeFeedSchema.parse(
        (
          await http({
            method: 'GET',
            url: '/home?platform=ios',
            headers: { 'accept-language': 'ru' },
          })
        ).json(),
      );
      expect(ios.sections.map((s) => s.type)).toEqual([
        'hero_banner',
        'trending',
        'premieres',
        'genres',
        'artists',
        'custom',
      ]);
      await prisma.homeLayoutSection.deleteMany({});
      await prisma.featuredItem.deleteMany({});
      await invalidate();
    });
  });

  describe('Admin muharriri sozlamalari', () => {
    it("bo'lim tili va tartibi (config), admin banneri faqat sarlavhasi bor tilda", async () => {
      const startsAt = new Date(Date.now() - 60_000);
      await prisma.featuredItem.create({
        data: {
          targetType: 'album',
          targetId: c.albumA,
          slot: 'banner',
          titleI18n: { 'uz-Latn': 'Admin banneri' },
          startsAt,
        },
      });
      await prisma.homeLayoutSection.createMany({
        data: [
          { type: 'hero_banner', position: 1, config: { order: { ru: 5, 'uz-Latn': 0 } } },
          { type: 'trending', position: 2, config: { order: { ru: 1, 'uz-Latn': 1 } } },
          { type: 'artists', position: 3, config: { locales: ['ru'], order: { ru: 0 } } },
        ],
      });
      await invalidate();
      const get = async (lang: string) =>
        homeFeedSchema.parse(
          (
            await http({ method: 'GET', url: '/home', headers: { 'accept-language': lang } })
          ).json(),
        ).sections;
      const uz = await get('uz-Latn');
      expect(uz.map((s) => s.type)).toEqual(['hero_banner', 'trending']);
      expect(uz[0].items[0].kind === 'banner' && uz[0].items[0].banner.title).toBe('Admin banneri');
      // Rus tilida: o'z tartibi, banner sarlavhasi yo'q — bo'sh bo'lim ko'rsatilmaydi.
      expect((await get('ru')).map((s) => s.type)).toEqual(['artists', 'trending']);

      const feed = async () => {
        await invalidate();
        return homeFeedSchema.parse((await http({ method: 'GET', url: '/home' })).json());
      };
      // Bannerlar bo'limi yashirilsa — banner yo'q; umuman qo'shilmagan yoki tartib tuzilmagan bo'lsa — bor.
      await prisma.homeLayoutSection.updateMany({
        where: { type: 'hero_banner' },
        data: { isActive: false },
      });
      expect((await feed()).banners).toEqual([]);
      await prisma.homeLayoutSection.deleteMany({ where: { type: 'hero_banner' } });
      const added = await feed();
      expect(added.banners.map((b) => b.title)).toEqual(['Admin banneri']);
      expect(added.blocks![0]).toEqual({ type: 'hero_banner', sectionId: null, title: null });
      await prisma.homeLayoutSection.deleteMany({});
      const plain = await feed();
      expect([plain.blocks, plain.banners.length]).toEqual([null, 1]);
      await prisma.homeLayoutSection.deleteMany({});
      await prisma.featuredItem.deleteMany({});
      await invalidate();
    });
  });

  describe('Janrlar va kayfiyatlar', () => {
    it("ro'yxat, janr sahifasi, kayfiyat sahifasi", async () => {
      const list = (await http({ method: 'GET', url: '/genres' })).json();
      expect(list.map((g: { slug: string }) => g.slug)).toEqual(['pop', 'rap']);
      const r = await http({ method: 'GET', url: '/genres/pop' });
      expect(r.statusCode).toBe(200);
      const g = genreDetailSchema.parse(r.json());
      expect(g.topTracks.map((t) => t.id)).toContain(c.t1);
      expect(g.topTracks.map((t) => t.id)).not.toContain(c.t5);
      expect(g.albums.map((a) => a.id)).toEqual(g.newReleases.map((a) => a.id));
      expect(g.artists.map((a) => a.id)).toContain(c.shahzoda);
      expect(g.playlists.map((p) => p.id)).toEqual([c.editorial]);
      const byId = await http({ method: 'GET', url: `/genres/${c.genreRap}` });
      expect(byId.json().slug).toBe('rap');
      const kidRap = genreDetailSchema.parse(
        (await http({ method: 'GET', url: `/genres/rap`, headers: bearer(kid.token) })).json(),
      );
      expect(kidRap.topTracks.map((t) => t.id)).not.toContain(c.t3);
      const moods = (await http({ method: 'GET', url: '/moods' })).json();
      expect(moods[0].slug).toBe('chill');
      const mood = (await http({ method: 'GET', url: '/moods/chill' })).json();
      expect(mood.playlists[0].id).toBe(c.editorial);
      expect(mood.tracks.map((t: { id: string }) => t.id)).toEqual(
        expect.arrayContaining([c.t1, c.t2]),
      );
    });

    it('topilmadi va validatsiya', async () => {
      expect((await http({ method: 'GET', url: '/genres/old' })).statusCode).toBe(404); // nofaol
      expect((await http({ method: 'GET', url: '/genres/nope' })).json().code).toBe(
        'GENRE_NOT_FOUND',
      );
      expect((await http({ method: 'GET', url: '/genres/bad%20slug!' })).statusCode).toBe(400);
      expect((await http({ method: 'GET', url: '/moods/nope' })).statusCode).toBe(404);
    });
  });

  describe("To'plamlar (/collections)", () => {
    it("tahririy to'plam: ko'rinmaydigan treklarsiz; ro'yxat", async () => {
      const r = await http({ method: 'GET', url: `/collections/${c.editorial}` });
      expect(r.statusCode).toBe(200);
      const col = collectionDetailSchema.parse(r.json());
      expect(col.tracks.map((t) => t.id)).toEqual([c.t1, c.t2]);
      expect(col.editorial).toBe(true);
      expect(col.ownerName).toBe('ZoʻrNavo');
      expect(col.totalDurationSec).toBe(360);
      const list = (await http({ method: 'GET', url: '/collections?genre=pop' })).json();
      expect(list.items.map((p: { id: string }) => p.id)).toEqual([c.editorial]);
      expect(list.nextCursor).toBeNull();
    });

    it("shaxsiy pleylist: egasi ko'radi, boshqalar va anonim — 404 (IDOR)", async () => {
      expect(
        (
          await http({
            method: 'GET',
            url: `/collections/${c.privatePlaylist}`,
            headers: bearer(bob.token),
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await http({
            method: 'GET',
            url: `/collections/${c.privatePlaylist}`,
            headers: bearer(alice.token),
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (await http({ method: 'GET', url: `/collections/${c.privatePlaylist}` })).statusCode,
      ).toBe(404);
      const scheduled = await prisma.playlist.findFirst({ where: { title: 'Kelajak pleylisti' } });
      expect((await http({ method: 'GET', url: `/collections/${scheduled!.id}` })).statusCode).toBe(
        404,
      );
      expect((await http({ method: 'GET', url: '/collections/not-a-uuid' })).statusCode).toBe(404);
      expect((await http({ method: 'GET', url: '/collections?limit=500' })).statusCode).toBe(400);
    });
  });

  describe("Qo'shiq matni", () => {
    it('sinxron LRC, kirill transliteratsiyasi, kesh sarlavhalari', async () => {
      const r = await http({ method: 'GET', url: `/tracks/${c.t1}/lyrics` });
      expect(r.statusCode).toBe(200);
      expect(String(r.headers['cache-control'])).toContain('s-maxage=86400');
      const l = trackLyricsSchema.parse(r.json());
      expect(l.synced).toBe(true);
      expect(l.lines).toEqual([
        { timeMs: 1500, text: "O'zbegim, jonim" },
        { timeMs: 5000, text: 'Sen mening shonim' },
      ]);
      expect(l.lrc).toContain('[00:01.50]');
      expect(l.availableLanguages).toEqual(expect.arrayContaining(['uz-Latn', 'uz-Cyrl']));
      const cyr = trackLyricsSchema.parse(
        (await http({ method: 'GET', url: `/tracks/${c.t1}/lyrics?lang=uz-Cyrl` })).json(),
      );
      expect(cyr.language).toBe('uz-Cyrl');
      expect(cyr.lines[1].text).toBe('Сен менинг шоним');
      expect(cyr.lrc).toBeNull();
    });

    it("matn yo'q / qoralama / ko'rinmaydigan trek — 404; noto'g'ri til — 400", async () => {
      expect((await http({ method: 'GET', url: `/tracks/${c.t2}/lyrics` })).json().code).toBe(
        'LYRICS_NOT_FOUND',
      );
      expect((await http({ method: 'GET', url: `/tracks/${c.t5}/lyrics` })).statusCode).toBe(404);
      expect((await http({ method: 'GET', url: `/tracks/${c.t7}/lyrics` })).statusCode).toBe(404);
      expect(
        (await http({ method: 'GET', url: `/tracks/${c.t1}/lyrics?lang=../../x` })).statusCode,
      ).toBe(400);
    });
  });

  describe("Artist sahifasi qo'shimchalari", () => {
    it("top treklar, diskografiya, ishtirok etgan relizlar, o'xshash artistlar", async () => {
      const top = (await http({ method: 'GET', url: '/artists/shahzoda/top-tracks' })).json();
      expect(top.monthlyListeners).toBe(500);
      expect(top.tracks[0].id).toBe(c.t1);
      expect(top.tracks.map((t: { id: string }) => t.id)).not.toContain(c.t6);
      const d = (await http({ method: 'GET', url: `/artists/${c.shahzoda}/discography` })).json();
      expect(d.albums.map((a: { id: string }) => a.id)).toEqual([c.albumA]);
      expect(d.singles.map((a: { id: string }) => a.id)).toEqual([c.singleS]);
      expect(d.appearsOn.map((a: { id: string }) => a.id)).toEqual([c.rapAlbum]);
      const kidD = (
        await http({
          method: 'GET',
          url: `/artists/${c.shahzoda}/discography`,
          headers: bearer(kid.token),
        })
      ).json();
      expect(kidD.appearsOn).toEqual([]); // explicit albom
      const rel = (await http({ method: 'GET', url: '/artists/shahzoda/related' })).json();
      expect(rel.artists.map((a: { id: string }) => a.id)).toContain(c.rapper); // birga ijro (feat.)
      expect(rel.artists.map((a: { id: string }) => a.id)).not.toContain(c.shahzoda);
      expect((await http({ method: 'GET', url: '/artists/nobody/related' })).statusCode).toBe(404);
    });
  });

  describe('Qidiruv (pg_trgm zaxirasi)', () => {
    it("eng yaxshi natija, lotin/kirill, tutuq belgisisiz so'rov", async () => {
      const r = await http({ method: 'GET', url: '/search?q=shahzoda' });
      expect(r.statusCode).toBe(200);
      const s = searchResultSchema.parse(r.json());
      expect(s.engine).toBe('db');
      expect(s.topResult?.type).toBe('artist');
      expect(s.artists[0].id).toBe(c.shahzoda);
      expect(s.tracks.map((t) => t.id)).toEqual(expect.arrayContaining([c.t1, c.t2]));
      const cyr = searchResultSchema.parse(
        (await http({ method: 'GET', url: `/search?q=${encodeURIComponent('Шаҳзода')}` })).json(),
      );
      expect(cyr.artists[0]?.id).toBe(c.shahzoda);
      const noApos = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=ozbegim' })).json(),
      );
      expect(noApos.tracks[0]?.id).toBe(c.t1);
      const curly = searchResultSchema.parse(
        (await http({ method: 'GET', url: `/search?q=${encodeURIComponent('o‘zbegim')}` })).json(),
      );
      expect(curly.tracks[0]?.id).toBe(c.t1);
      const pl = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=sokin&type=playlist' })).json(),
      );
      expect(pl.playlists.map((p) => p.id)).toEqual([c.editorial]);
    });

    it('filtrlar: explicit, hideExplicit, hudud, reliz vaqti, janr', async () => {
      const all = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=ko%CA%BBcha&type=track' })).json(),
      );
      expect(all.tracks.map((t) => t.id)).toContain(c.t3);
      const noExplicit = searchResultSchema.parse(
        (
          await http({ method: 'GET', url: '/search?q=ko%CA%BBcha&type=track&explicit=false' })
        ).json(),
      );
      expect(noExplicit.tracks.map((t) => t.id)).not.toContain(c.t3);
      const kidS = searchResultSchema.parse(
        (
          await http({
            method: 'GET',
            url: '/search?q=ko%CA%BBcha&type=track',
            headers: bearer(kid.token),
          })
        ).json(),
      );
      expect(kidS.tracks.map((t) => t.id)).not.toContain(c.t3);
      const kz = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=faqat' })).json(),
      );
      expect(kz.tracks).toEqual([]);
      const future = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=ertangi' })).json(),
      );
      expect(future.tracks).toEqual([]);
      const rapOnly = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=shahzoda&type=track&genre=rap' })).json(),
      );
      expect(rapOnly.tracks.map((t) => t.id)).toEqual([c.t4]);
    });

    it('sahifalash (cursor) va validatsiya', async () => {
      const p1 = searchResultSchema.parse(
        (await http({ method: 'GET', url: '/search?q=qo%CA%BBshiq&type=track&limit=2' })).json(),
      );
      expect(p1.tracks).toHaveLength(2);
      expect(p1.nextCursor).toBeTruthy();
      const p2 = searchResultSchema.parse(
        (
          await http({
            method: 'GET',
            url: `/search?q=qo%CA%BBshiq&type=track&limit=2&cursor=${p1.nextCursor}`,
          })
        ).json(),
      );
      expect(p2.tracks).toHaveLength(2);
      expect(p2.topResult).toBeNull();
      expect(p2.tracks.map((t) => t.id).some((id) => p1.tracks.some((t) => t.id === id))).toBe(
        false,
      );
      expect((await http({ method: 'GET', url: '/search?q=' })).statusCode).toBe(400);
      expect((await http({ method: 'GET', url: `/search?q=${'a'.repeat(101)}` })).statusCode).toBe(
        400,
      );
      expect(
        (await http({ method: 'GET', url: `/search?q=a&cursor=${p1.nextCursor}` })).json().code,
      ).toBe('INVALID_CURSOR');
      expect(
        (await http({ method: 'GET', url: '/search?q=a&type=track&cursor=bogus' })).json().code,
      ).toBe('INVALID_CURSOR');
      expect((await http({ method: 'GET', url: '/search?q=a&type=label' })).statusCode).toBe(400);
    });

    it("klip/videolar (W34): bo'lim, lotin/kirill, explicit, hudud, holat va reliz vaqti, janr filtri", async () => {
      const v = await seedVideos(prisma, c);
      await app.get(DiscoveryCacheService).invalidate([DISCOVERY_CACHE_TAGS.search]);
      const ids = (s: { videos: { id: string }[] }) => s.videos.map((x) => x.id);
      const q = async (qs: string, headers: Record<string, string> = {}) =>
        searchResultSchema.parse(
          (await http({ method: 'GET', url: `/search?${qs}`, headers })).json(),
        );
      const klip = await q('q=klip&type=video');
      expect(klip.engine).toBe('db');
      expect(ids(klip)).toEqual(expect.arrayContaining([v.clip, v.explicit]));
      for (const hidden of [v.kz, v.draft, v.future]) expect(ids(klip)).not.toContain(hidden);
      expect(klip.tracks).toEqual([]); // aniq type — faqat videolar
      expect(ids(await q('q=klip&type=video&explicit=false'))).not.toContain(v.explicit);
      expect(ids(await q('q=klip&type=video', bearer(kid.token)))).not.toContain(v.explicit);
      // Artist nomi bo'yicha (type=all — videolar bo'limi), kirill so'rov
      expect(ids(await q('q=shahzoda'))).toEqual(expect.arrayContaining([v.clip, v.live]));
      expect(ids(await q(`q=${encodeURIComponent('Ўзбегим')}&type=video`))[0]).toBe(v.clip);
      expect((await q('q=shahzoda&genre=rap')).videos).toEqual([]);
      const card = klip.videos.find((x) => x.id === v.clip)!;
      expect(card).toMatchObject({ title: 'Oʻzbegim (klip)', source: 'youtube', trackId: c.t1 });
      expect(card.artists[0].id).toBe(c.shahzoda);
    });

    it("avtoto'ldirish va so'nggi qidiruvlar (faqat egasi, cheklangan)", async () => {
      const sug = (await http({ method: 'GET', url: '/search/suggest?q=shah' })).json();
      expect(sug.suggestions[0]).toMatchObject({
        type: 'artist',
        id: c.shahzoda,
        text: 'Shahzoda',
      });
      expect((await http({ method: 'GET', url: '/me/search/recent' })).statusCode).toBe(401);
      expect(
        (await http({ method: 'POST', url: '/me/search/recent', payload: { query: 'x' } }))
          .statusCode,
      ).toBe(401);
      await app.get(SettingsService).set('search_config', { recentLimit: 3, synonyms: {} });
      for (const q of ['Shahzoda', 'Yulduz', 'Rapper', 'Oʻzbegim', 'shahzoda']) {
        const r = await http({
          method: 'POST',
          url: '/me/search/recent',
          headers: bearer(alice.token),
          payload: {
            query: q,
            ...(q === 'Yulduz' ? { clickedType: 'artist', clickedId: c.yulduz } : {}),
          },
        });
        expect(r.statusCode).toBe(200);
      }
      const list = (
        await http({ method: 'GET', url: '/me/search/recent', headers: bearer(alice.token) })
      ).json();
      expect(list.items.map((i: { query: string }) => i.query)).toEqual([
        'shahzoda',
        'Oʻzbegim',
        'Rapper',
      ]);
      expect(
        (await http({ method: 'GET', url: '/me/search/recent', headers: bearer(bob.token) })).json()
          .items,
      ).toEqual([]);
      const sugWithRecent = (
        await http({ method: 'GET', url: '/search/suggest?q=rap', headers: bearer(alice.token) })
      ).json();
      expect(sugWithRecent.suggestions[0]).toMatchObject({ type: 'query', text: 'Rapper' });
      expect(
        (
          await http({
            method: 'POST',
            url: '/me/search/recent',
            headers: bearer(alice.token),
            payload: { query: '' },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await http({
            method: 'POST',
            url: '/me/search/recent',
            headers: bearer(alice.token),
            payload: { query: 'a', clickedId: 'nope' },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await http({
            method: 'DELETE',
            url: '/me/search/recent?q=Rapper',
            headers: bearer(alice.token),
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (
          await http({ method: 'GET', url: '/me/search/recent', headers: bearer(alice.token) })
        ).json().items,
      ).toHaveLength(2);
      expect(
        (await http({ method: 'DELETE', url: '/me/search/recent', headers: bearer(alice.token) }))
          .statusCode,
      ).toBe(204);
      expect(
        (
          await http({ method: 'GET', url: '/me/search/recent', headers: bearer(alice.token) })
        ).json().items,
      ).toEqual([]);
      expect(await prisma.searchHistory.count({ where: { userId: alice.id } })).toBe(0);
    });

    it("admin qidiruv endpointlari: ruxsatsiz 403, Meili yo'q — 503", async () => {
      expect(
        (await http({ method: 'POST', url: '/admin/search/reindex', headers: bearer(alice.token) }))
          .statusCode,
      ).toBe(403);
      const staff = await makeUser(app, 'Staff', { roles: ['listener', 'staff'], mfa: true });
      expect(
        (await http({ method: 'POST', url: '/admin/search/reindex', headers: bearer(staff.token) }))
          .statusCode,
      ).toBe(403);
      await grantPermissions(app, staff.id, ['catalog.read', 'catalog.write']);
      expect(
        (
          await http({ method: 'GET', url: '/admin/search/status', headers: bearer(staff.token) })
        ).json(),
      ).toMatchObject({ enabled: false, healthy: false });
      const r = await http({
        method: 'POST',
        url: '/admin/search/reindex',
        headers: bearer(staff.token),
        payload: { entity: 'track' },
      });
      expect(r.statusCode).toBe(503);
      expect(r.json().code).toBe('SEARCH_UNAVAILABLE');
      expect(
        (
          await http({
            method: 'POST',
            url: '/admin/search/reindex',
            headers: bearer(staff.token),
            payload: { entity: 'label' },
          })
        ).statusCode,
      ).toBe(400);
    });
  });

  describe('Chartlar', () => {
    it("snapshot qurish, oldingi o'rin, mamlakat, albom/artist chartlari, ro'yxat", async () => {
      const cur = lastCompletePeriod('weekly');
      const prev = previousPeriod('weekly', cur.start);
      await seedDailyStats(app, [
        { date: prev.start, trackId: c.t2, plays: 50, byCountry: { UZ: 50 } },
        { date: prev.start, trackId: c.t1, plays: 10, byCountry: { UZ: 10 } },
        { date: cur.start, trackId: c.t1, plays: 100, byCountry: { UZ: 20, KZ: 80 } },
        { date: addDays(cur.start, 1), trackId: c.t2, plays: 40, byCountry: { UZ: 40 } },
        { date: addDays(cur.start, 2), trackId: c.t3, plays: 70, byCountry: { UZ: 70 } },
        { date: addDays(cur.start, 2), trackId: c.t5, plays: 999 }, // qoralama — chartga kirmaydi
      ]);
      await prisma.dailyArtistStats.createMany({
        data: [
          { date: cur.start, artistId: c.shahzoda, plays: 140 },
          { date: cur.start, artistId: c.rapper, plays: 70 },
        ],
      });
      const jobs = app.get(DiscoveryJobsService);
      await jobs.run({ type: 'charts.build', period: 'weekly', date: isoDate(prev.start) });
      const built = (await jobs.run({ type: 'charts.build', period: 'weekly' })) as {
        charts: unknown[];
      };
      expect(built.charts.length).toBeGreaterThanOrEqual(2);

      const r = await http({ method: 'GET', url: '/charts/weekly' });
      expect(r.statusCode).toBe(200);
      const ch = chartSchema.parse(r.json());
      expect(ch.periodStart).toBe(isoDate(cur.start));
      expect(ch.items.map((i) => [i.rank, i.track?.id, i.previousRank])).toEqual([
        [1, c.t1, 2],
        [2, c.t3, null],
        [3, c.t2, 1],
      ]);
      expect(ch.items[0].peakRank).toBe(1);
      expect(ch.items[0].periodsOnChart).toBe(2);
      const kidCh = chartSchema.parse(
        (await http({ method: 'GET', url: '/charts/weekly', headers: bearer(kid.token) })).json(),
      );
      expect(kidCh.items.map((i) => i.track?.id)).toEqual([c.t1, c.t2]);
      const uz = chartSchema.parse(
        (await http({ method: 'GET', url: '/charts/weekly?country=uz' })).json(),
      );
      expect(uz.country).toBe('UZ');
      expect(uz.items.map((i) => i.track?.id)).toEqual([c.t3, c.t2, c.t1]);
      const pop = chartSchema.parse(
        (await http({ method: 'GET', url: '/charts/weekly?genre=pop' })).json(),
      );
      expect(pop.genre?.slug).toBe('pop');
      expect(pop.items.map((i) => i.track?.id)).toEqual([c.t1, c.t2]);
      const old = chartSchema.parse(
        (await http({ method: 'GET', url: `/charts/weekly?date=${isoDate(prev.end)}` })).json(),
      );
      expect(old.items[0].track?.id).toBe(c.t2);
      const albums = chartSchema.parse(
        (await http({ method: 'GET', url: '/charts/weekly?type=albums' })).json(),
      );
      expect(albums.items[0]).toMatchObject({ rank: 1, plays: 100 });
      expect(albums.items[0].album?.id).toBe(c.albumA);
      const artists = chartSchema.parse(
        (await http({ method: 'GET', url: '/charts/weekly?type=artists' })).json(),
      );
      expect(artists.items.map((i) => i.artist?.id)).toEqual([c.shahzoda, c.rapper]);
      const list = (await http({ method: 'GET', url: '/charts' })).json();
      expect(
        list.charts.find(
          (x: { period: string; country: string | null; genre: unknown }) =>
            x.period === 'weekly' && !x.country && !x.genre,
        ).top[0].id,
      ).toBe(c.t1);
      const empty = chartSchema.parse((await http({ method: 'GET', url: '/charts/daily' })).json());
      expect(empty.items).toEqual([]);
    });

    it('validatsiya va admin qayta qurish (ruxsat)', async () => {
      expect((await http({ method: 'GET', url: '/charts/yearly' })).statusCode).toBe(400);
      expect(
        (await http({ method: 'GET', url: '/charts/weekly?date=2026-02-30' })).statusCode,
      ).toBe(400);
      expect((await http({ method: 'GET', url: '/charts/weekly?type=videos' })).statusCode).toBe(
        400,
      );
      expect((await http({ method: 'GET', url: '/charts/weekly?genre=nope' })).statusCode).toBe(
        404,
      );
      expect(
        (await http({ method: 'POST', url: '/admin/charts/rebuild', payload: { period: 'daily' } }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await http({
            method: 'POST',
            url: '/admin/charts/rebuild',
            headers: bearer(alice.token),
            payload: { period: 'daily' },
          })
        ).statusCode,
      ).toBe(403);
      const editor = await makeUser(app, 'Editor', { roles: ['listener', 'staff'], mfa: true });
      await grantPermissions(app, editor.id, ['editorial.manage']);
      expect(
        (
          await http({
            method: 'POST',
            url: '/admin/charts/rebuild',
            headers: bearer(editor.token),
            payload: { period: 'yearly' },
          })
        ).statusCode,
      ).toBe(400);
      const ok = await http({
        method: 'POST',
        url: '/admin/charts/rebuild',
        headers: bearer(editor.token),
        payload: { period: 'monthly' },
      });
      expect(ok.statusCode).toBe(200);
      expect(
        await eventually(
          () =>
            prisma.auditLog.count({ where: { action: 'charts.rebuild', actorUserId: editor.id } }),
          (n) => n === 1,
        ),
      ).toBe(1);
    });
  });

  describe('Tavsiyalar, radio, Discover Weekly, oylik tinglovchilar', () => {
    let listeners: { id: string; token: string }[] = [];

    before(async () => {
      listeners = await Promise.all(['L1', 'L2', 'L3'].map((n) => makeUser(app, n)));
      const rows = listeners.flatMap((u) => [
        { userId: u.id, trackId: c.t1, artistId: c.shahzoda, n: 3 },
        { userId: u.id, trackId: c.t4, artistId: c.rapper },
        { userId: u.id, trackId: c.extra[0], artistId: c.shahzoda },
      ]);
      // Alice faqat t1 ni tinglagan — qo'shnilari (t4, extra[0]) tavsiya qilinishi kerak.
      rows.push({ userId: alice.id, trackId: c.t1, artistId: c.shahzoda, n: 5 });
      rows.push({ userId: kid.id, trackId: c.t1, artistId: c.shahzoda, n: 2 });
      await seedPlays(app, rows);
      await app.get(SettingsService).set('recs_config', {
        windowDays: 30,
        minCooccurrence: 2,
        neighbours: 20,
        maxTracksPerUser: 100,
        discoverWeeklySize: 5,
        radioMaxPerArtist: 3,
      });
    });

    it("qo'shnilarni hisoblash (admin, ruxsat bilan) va shaxsiy tavsiyalar", async () => {
      expect(
        (
          await http({
            method: 'POST',
            url: '/admin/recommendations/recompute',
            headers: bearer(alice.token),
          })
        ).statusCode,
      ).toBe(403);
      const ops = await makeUser(app, 'Ops', { roles: ['listener', 'staff'], mfa: true });
      await grantPermissions(app, ops.id, ['ops.manage']);
      const r = await http({
        method: 'POST',
        url: '/admin/recommendations/recompute',
        headers: bearer(ops.token),
        payload: {},
      });
      expect(r.statusCode).toBe(200);
      expect(r.json().tracks).toBeGreaterThanOrEqual(3);
      expect((await http({ method: 'GET', url: '/me/recommendations' })).statusCode).toBe(401);
      const recs = recommendationsSchema.parse(
        (
          await http({ method: 'GET', url: '/me/recommendations', headers: bearer(alice.token) })
        ).json(),
      );
      expect(
        recs.forYou
          .slice(0, 2)
          .map((t) => t.id)
          .sort(),
      ).toEqual([c.t4, c.extra[0]].sort());
      expect(recs.forYou.map((t) => t.id)).not.toContain(c.t1); // yaqinda tinglangan
      expect(recs.becauseYouListened[0].seed.id).toBe(c.t1);
      expect(recs.becauseYouListened[0].tracks.map((t) => t.id)).toEqual(
        expect.arrayContaining([c.t4, c.extra[0]]),
      );
      // Alice Shahzoda'ni kuzatadi → yangi relizlar.
      await prisma.artistFollow.create({ data: { userId: alice.id, artistId: c.shahzoda } });
      const recs2 = recommendationsSchema.parse(
        (
          await http({ method: 'GET', url: '/me/recommendations', headers: bearer(alice.token) })
        ).json(),
      );
      expect(recs2.newFromFollowed.map((a) => a.id)).toEqual(
        expect.arrayContaining([c.albumA, c.singleS]),
      );
      expect(recs2.newFromFollowed.map((a) => a.id)).not.toContain(c.futureAlbum);
    });

    it("radio: urug' birinchi, takrorlanmaydi, explicit filtri, boshqa foydalanuvchi sessiyasi — 404", async () => {
      const r = await http({
        method: 'POST',
        url: '/radio',
        headers: bearer(alice.token),
        payload: { seedType: 'track', seedId: c.t1, limit: 5 },
      });
      expect(r.statusCode).toBe(200);
      const b1 = radioBatchSchema.parse(r.json());
      expect(b1.tracks[0].id).toBe(c.t1);
      expect(b1.tracks.length).toBe(5);
      const seen = new Set(b1.tracks.map((t) => t.id));
      expect(seen.size).toBe(5);
      const b2 = radioBatchSchema.parse(
        (
          await http({
            method: 'GET',
            url: `/radio/${b1.sessionId}/next?limit=4`,
            headers: bearer(alice.token),
          })
        ).json(),
      );
      expect(b2.tracks.length).toBe(4);
      for (const t of b2.tracks) expect(seen.has(t.id)).toBe(false);
      for (const t of [...b1.tracks, ...b2.tracks]) expect([c.t5, c.t6, c.t7]).not.toContain(t.id);
      // Katalog kichik — radio baribir tugamaydi.
      const b3 = radioBatchSchema.parse(
        (
          await http({
            method: 'GET',
            url: `/radio/${b1.sessionId}/next?limit=10`,
            headers: bearer(alice.token),
          })
        ).json(),
      );
      expect(b3.tracks.length).toBeGreaterThan(0);
      expect(
        (
          await http({
            method: 'GET',
            url: `/radio/${b1.sessionId}/next`,
            headers: bearer(bob.token),
          })
        ).statusCode,
      ).toBe(404);
      expect((await http({ method: 'GET', url: `/radio/${b1.sessionId}/next` })).statusCode).toBe(
        401,
      );

      const kr = radioBatchSchema.parse(
        (
          await http({
            method: 'POST',
            url: '/radio',
            headers: bearer(kid.token),
            payload: { seedType: 'artist', seedId: c.rapper, limit: 20 },
          })
        ).json(),
      );
      expect(kr.tracks.map((t) => t.id)).not.toContain(c.t3);
      expect(kr.tracks.every((t) => !t.explicit)).toBe(true);
      expect(
        (
          await http({
            method: 'POST',
            url: '/radio',
            headers: bearer(kid.token),
            payload: { seedType: 'track', seedId: c.t3 },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await http({
            method: 'POST',
            url: '/radio',
            headers: bearer(alice.token),
            payload: { seedType: 'track', seedId: c.t5 },
          })
        ).statusCode,
      ).toBe(404);
      // Albom — bepul "To'lqin" dvigateli urug'i (oqim huquqi bo'lmaganda klient shuni ishlatadi); noma'lum tur — 400.
      const albumRadio = await http({
        method: 'POST',
        url: '/radio',
        headers: bearer(alice.token),
        payload: { seedType: 'album', seedId: c.albumA },
      });
      expect([albumRadio.statusCode, albumRadio.json().seed?.type]).toEqual([200, 'album']);
      expect(
        (
          await http({
            method: 'POST',
            url: '/radio',
            headers: bearer(alice.token),
            payload: { seedType: 'playlist', seedId: c.albumA },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await http({
            method: 'POST',
            url: '/radio',
            headers: bearer(alice.token),
            payload: { seedType: 'track', seedId: c.t1, limit: 500 },
          })
        ).statusCode,
      ).toBe(400);
    });

    it('Discover Weekly: egasi uchun yaratiladi, boshqalarga 404', async () => {
      expect((await http({ method: 'GET', url: '/me/discover-weekly' })).statusCode).toBe(401);
      const r = await http({
        method: 'GET',
        url: '/me/discover-weekly',
        headers: bearer(alice.token),
      });
      expect(r.statusCode).toBe(200);
      const dw = collectionDetailSchema.parse(r.json());
      expect(dw.kind).toBe('system');
      expect(dw.isPublic).toBe(false);
      expect(dw.title).toBe('Haftalik kashfiyot');
      expect(dw.tracks.length).toBeGreaterThan(0);
      expect(dw.tracks.length).toBeLessThanOrEqual(5);
      expect(dw.tracks.map((t) => t.id)).not.toContain(c.t1); // allaqachon tinglangan
      expect(dw.tracks.map((t) => t.id)).toContain(c.t4);
      const again = collectionDetailSchema.parse(
        (
          await http({ method: 'GET', url: '/me/discover-weekly', headers: bearer(alice.token) })
        ).json(),
      );
      expect(again.id).toBe(dw.id);
      expect(
        (await http({ method: 'GET', url: `/collections/${dw.id}`, headers: bearer(alice.token) }))
          .statusCode,
      ).toBe(200);
      expect(
        (await http({ method: 'GET', url: `/collections/${dw.id}`, headers: bearer(bob.token) }))
          .statusCode,
      ).toBe(404);
      expect((await http({ method: 'GET', url: `/collections/${dw.id}` })).statusCode).toBe(404);
      const res = (await app.get(DiscoveryJobsService).run({ type: 'recs.discover_weekly' })) as {
        generated: number;
      };
      expect(res.generated).toBeGreaterThanOrEqual(4);
      expect(
        await prisma.playlist.count({ where: { kind: 'system', ownerUserId: alice.id } }),
      ).toBe(1);
    });

    it('sozlamalar parallel saqlansa ham shaxsiy tavsiyalarni oʻchirish yoʻqolmaydi', async () => {
      const patch = (payload: Record<string, unknown>) =>
        http({ method: 'PATCH', url: '/me', headers: bearer(alice.token), payload });
      for (let i = 0; i < 5; i++) {
        await patch({ personalizedRecommendations: true, showSupporterBadges: true });
        const res = await Promise.all([
          patch({ personalizedRecommendations: false }),
          patch({ showSupporterBadges: false }),
          patch({ audioQuality: i % 2 ? 'high' : 'low' }),
        ]);
        expect(res.map((r) => r.statusCode)).toEqual([200, 200, 200]);
        const me = await http({ method: 'GET', url: '/me', headers: bearer(alice.token) });
        expect(me.json().preferences).toMatchObject({
          personalizedRecommendations: false,
          showSupporterBadges: false,
          audioQuality: i % 2 ? 'high' : 'low',
        });
      }
      await patch({ personalizedRecommendations: true, showSupporterBadges: true });
      // Oʻchirib, haftalik tanlovni ochmasdan qayta yoqilsa ham u boʻsh qolmaydi
      const dw = await http({
        method: 'GET',
        url: '/me/discover-weekly',
        headers: bearer(alice.token),
      });
      expect(dw.json().tracks.length).toBeGreaterThan(0);
    });

    it('shaxsiy tavsiyalar oʻchirilsa: server tarixdan foydalanmaydi (tavsiyalar, bosh sahifa, haftalik tanlov, worker)', async () => {
      const get = async (url: string) =>
        (await http({ method: 'GET', url, headers: bearer(alice.token) })).json();
      const toggle = async (personalizedRecommendations: boolean) => {
        const r = await http({
          method: 'PATCH',
          url: '/me',
          headers: bearer(alice.token),
          payload: { personalizedRecommendations },
        });
        expect(r.statusCode).toBe(200);
        expect(r.json().preferences).toMatchObject({ personalizedRecommendations });
      };
      const dwRow = () =>
        prisma.playlist.findFirstOrThrow({
          where: { kind: 'system', ownerUserId: alice.id },
          include: { tracks: true },
        });
      // Avval keshni to'ldiramiz: o'chirilgach eski shaxsiy natija ham qaytmasligi kerak
      expect(recommendationsSchema.parse(await get('/me/recommendations'))).toMatchObject({
        personalized: true,
        forYou: expect.arrayContaining([expect.anything()]),
      });
      const hasRecs = (h: { sections: { type: string }[] }) =>
        h.sections.some((s) => s.type === 'recommendations');
      expect((await dwRow()).tracks.length).toBeGreaterThan(0);

      await toggle(false);
      const off = recommendationsSchema.parse(await get('/me/recommendations'));
      expect(off).toMatchObject({ personalized: false, forYou: [], becauseYouListened: [] });
      // O'zi obuna bo'lgan artistlar yangiliklari — tarix asosidagi tavsiya emas
      expect(off.newFromFollowed.length).toBeGreaterThan(0);
      expect(hasRecs(await get('/home'))).toBe(false);
      // Tarix asosidagi haftalik tanlov darhol o'chiriladi va worker qayta yaratmaydi
      expect((await dwRow()).tracks).toHaveLength(0);
      await app.get(DiscoveryJobsService).run({ type: 'recs.discover_weekly' });
      expect((await dwRow()).tracks).toHaveLength(0);
      const dw = collectionDetailSchema.parse(await get('/me/discover-weekly'));
      expect(dw.description).toContain('Tinglash tarixingiz hisobga olinmaydi');
      expect((await dwRow()).metadata).toMatchObject({ personalized: false });

      await toggle(true);
      expect(recommendationsSchema.parse(await get('/me/recommendations'))).toMatchObject({
        personalized: true,
        forYou: expect.arrayContaining([expect.anything()]),
      });
      expect((await get('/me/discover-weekly')).description).toContain('Siz uchun');
      expect((await dwRow()).metadata).toMatchObject({ personalized: true });
    });

    it('oylik tinglovchilar (28 kun noyob) va kesh invalidatsiyasi vazifasi', async () => {
      const jobs = app.get(DiscoveryJobsService);
      await jobs.run({ type: 'artists.monthly_listeners' });
      const [s, rp, y] = await Promise.all(
        [c.shahzoda, c.rapper, c.yulduz].map((id) =>
          prisma.artist.findUniqueOrThrow({ where: { id } }),
        ),
      );
      expect(s.monthlyListeners).toBe(5); // L1–L3, Alice, Kid (t4'dagi featured ham hisoblanadi)
      expect(rp.monthlyListeners).toBe(3);
      expect(y.monthlyListeners).toBe(0);
      await expect(
        jobs.handle('discovery', { type: 'cache.invalidate', tags: [] }),
      ).rejects.toThrow();
      expect(await jobs.handle('discovery', { type: 'cache.invalidate', tags: ['home'] })).toEqual({
        invalidated: 1,
      });
      await expect(
        jobs.handle('search-index', { op: 'upsert', entity: 'track', ids: ['x'] }),
      ).rejects.toThrow();
      await expect(jobs.handle('unknown', {})).rejects.toThrow();
    });
  });
});
