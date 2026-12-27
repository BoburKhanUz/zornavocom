import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeCatalog, makeUser, type CatalogFixture, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Kutubxona: layklar, obunalar, saqlangan albomlar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let cat: CatalogFixture;
  let alice: TestUser;
  let bob: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cat = await makeCatalog(app);
    alice = await makeUser(app, { name: 'Alice' });
    bob = await makeUser(app, { name: 'Bob' });
  });

  after(async () => {
    await app.close();
  });

  it('avtorizatsiyasiz — 401', async () => {
    expect((await http({ method: 'GET', url: '/me/likes' })).statusCode).toBe(401);
    expect(
      (await http({ method: 'PUT', url: `/me/likes/tracks/${cat.trackIds[0]}` })).statusCode,
    ).toBe(401);
  });

  it("trek layki idempotent, hisoblagich izchil (web va mobil yo'llari)", async () => {
    const t = cat.trackIds[0];
    const r1 = await http({ method: 'PUT', url: `/me/likes/tracks/${t}`, headers: alice.headers });
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toEqual({ active: true, count: 1 });
    // takroriy PUT hisoblagichni oshirmaydi
    expect(
      (await http({ method: 'PUT', url: `/me/likes/${t}`, headers: alice.headers })).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (await http({ method: 'PUT', url: `/me/likes/${t}`, headers: bob.headers })).json(),
    ).toEqual({ active: true, count: 2 });
    await Promise.all(
      [1, 2, 3].map(() =>
        http({ method: 'PUT', url: `/me/likes/tracks/${cat.trackIds[1]}`, headers: alice.headers }),
      ),
    );
    expect((await prisma.track.findUnique({ where: { id: cat.trackIds[1] } }))!.likeCount).toBe(1);

    const list = (
      await http({ method: 'GET', url: '/me/likes/tracks', headers: alice.headers })
    ).json();
    expect(list.items.map((x: { id: string }) => x.id)).toEqual([cat.trackIds[1], t]);
    expect(list.items[0].liked).toBe(true);
    expect(list.nextCursor).toBeNull();
    // mobil yo'li ham xuddi shu
    expect(
      (await http({ method: 'GET', url: '/me/likes', headers: alice.headers })).json().items,
    ).toHaveLength(2);

    const contains = (
      await http({
        method: 'GET',
        url: `/me/likes/contains?ids=${t},${cat.trackIds[2]}`,
        headers: alice.headers,
      })
    ).json();
    expect(contains).toEqual({ [t]: true, [cat.trackIds[2]]: false });

    expect(
      (
        await http({ method: 'DELETE', url: `/me/likes/tracks/${t}`, headers: alice.headers })
      ).json(),
    ).toEqual({ active: false, count: 1 });
    expect(
      (await http({ method: 'DELETE', url: `/me/likes/${t}`, headers: alice.headers })).json(),
    ).toEqual({ active: false, count: 1 });
  });

  it('sahifalash: kursor', async () => {
    for (const t of cat.trackIds)
      await http({ method: 'PUT', url: `/me/likes/tracks/${t}`, headers: bob.headers });
    const p1 = (
      await http({ method: 'GET', url: '/me/likes/tracks?limit=2', headers: bob.headers })
    ).json();
    expect(p1.items).toHaveLength(2);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = (
      await http({
        method: 'GET',
        url: `/me/likes/tracks?limit=2&cursor=${p1.nextCursor}`,
        headers: bob.headers,
      })
    ).json();
    expect(p2.items).toHaveLength(2);
    const all = [...p1.items, ...p2.items].map((x: { id: string }) => x.id);
    expect(new Set(all).size).toBe(4);
    expect(
      (await http({ method: 'GET', url: '/me/likes/tracks?limit=500', headers: bob.headers }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await http({ method: 'GET', url: '/me/likes/tracks?cursor=@@@', headers: bob.headers })
      ).json().code,
    ).toBe('INVALID_CURSOR');
  });

  it("validatsiya va mavjud bo'lmagan obyekt", async () => {
    expect(
      (await http({ method: 'PUT', url: '/me/likes/tracks/not-a-uuid', headers: alice.headers }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'PUT',
          url: '/me/likes/tracks/01a29e04-0000-7000-8000-000000000000',
          headers: alice.headers,
        })
      ).statusCode,
    ).toBe(404);
    const draft = await prisma.track.create({
      data: {
        slug: 'draft-x',
        title: 'D',
        rightsHolderType: 'artist',
        ownerArtistId: cat.artistId,
      },
    });
    expect(
      (await http({ method: 'PUT', url: `/me/likes/tracks/${draft.id}`, headers: alice.headers }))
        .statusCode,
    ).toBe(404);
  });

  it('albomlar va artistlar', async () => {
    expect(
      (
        await http({ method: 'PUT', url: `/me/albums/${cat.albumId}`, headers: alice.headers })
      ).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (
        await http({
          method: 'PUT',
          url: `/me/likes/albums/${cat.albumId}`,
          headers: alice.headers,
        })
      ).json(),
    ).toEqual({ active: true, count: 1 });
    const albums = (
      await http({ method: 'GET', url: '/me/albums', headers: alice.headers })
    ).json();
    expect(albums.items[0].id).toBe(cat.albumId);

    expect(
      (
        await http({
          method: 'PUT',
          url: `/me/following/artists/${cat.artistId}`,
          headers: alice.headers,
        })
      ).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (
        await http({ method: 'PUT', url: `/me/follows/${cat.artistId}`, headers: bob.headers })
      ).json(),
    ).toEqual({ active: true, count: 2 });
    expect((await prisma.artist.findUnique({ where: { id: cat.artistId } }))!.followerCount).toBe(
      2,
    );
    const follows = (
      await http({ method: 'GET', url: '/me/follows', headers: alice.headers })
    ).json();
    expect(follows.items.map((a: { id: string }) => a.id)).toEqual([cat.artistId]);
    expect(
      (
        await http({
          method: 'GET',
          url: `/me/following/artists/contains?ids=${cat.artistId},${cat.artist2Id}`,
          headers: alice.headers,
        })
      ).json(),
    ).toEqual({
      [cat.artistId]: true,
      [cat.artist2Id]: false,
    });
    expect(
      (
        await http({ method: 'DELETE', url: `/me/follows/${cat.artistId}`, headers: bob.headers })
      ).json(),
    ).toEqual({ active: false, count: 1 });
  });

  it("kutubxona umumiy ko'rinishi", async () => {
    const r = await http({ method: 'GET', url: '/me/library', headers: alice.headers });
    expect(r.statusCode).toBe(200);
    expect(r.json().counts).toMatchObject({
      likedTracks: 1,
      savedAlbums: 1,
      followedArtists: 1,
      playlists: 0,
    });
  });
});
