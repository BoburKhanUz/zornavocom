import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { publicUserProfileSchema } from '@zornavo/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeUser, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Ommaviy profil va foydalanuvchiga obuna', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let a: TestUser;
  let b: TestUser;
  let c: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    a = await makeUser(app, { name: 'Ali' });
    b = await makeUser(app, { name: 'Vali' });
    c = await makeUser(app, { name: 'Gani' });
    await prisma.user.update({
      where: { id: b.id },
      data: { phone: '+998901112233', email: 'vali@example.com' },
    });
    await prisma.playlist.create({
      data: {
        ownerUserId: b.id,
        title: 'Ochiq',
        kind: 'user',
        visibility: 'public',
        shareToken: 'tok-public-xxxxxxxxxxxx',
      },
    });
    await prisma.playlist.create({
      data: {
        ownerUserId: b.id,
        title: 'Yopiq',
        kind: 'user',
        visibility: 'private',
        shareToken: 'tok-private-xxxxxxxxxxx',
      },
    });
  });

  after(async () => {
    await app.close();
  });

  it("profil: mehmon ham ko'radi, shaxsiy maydonlar qaytarilmaydi", async () => {
    const r = await http({ method: 'GET', url: `/users/${b.id}` });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(publicUserProfileSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({
      id: b.id,
      displayName: 'Vali',
      followerCount: 0,
      followingCount: 0,
      publicPlaylistCount: 1,
      isFollowing: false,
      isSelf: false,
    });
    expect(JSON.stringify(body)).not.toContain('998901112233');
    expect(JSON.stringify(body)).not.toContain('vali@example.com');
    expect(Object.keys(body).sort()).toEqual([
      'avatarUrl',
      'displayName',
      'followerCount',
      'followingCount',
      'id',
      'isFollowing',
      'isSelf',
      'memberSince',
      'publicPlaylistCount',
      'username',
    ]);
    expect(
      (await http({ method: 'GET', url: `/users/${b.id}`, headers: b.headers })).json().isSelf,
    ).toBe(true);
  });

  it("obuna: idempotent, hisoblagichlar, ro'yxat, bekor qilish", async () => {
    expect(
      (
        await http({ method: 'PUT', url: `/me/following/users/${b.id}`, headers: a.headers })
      ).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (
        await http({ method: 'PUT', url: `/me/following/users/${b.id}`, headers: a.headers })
      ).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (
        await http({ method: 'PUT', url: `/me/following/users/${b.id}`, headers: c.headers })
      ).json(),
    ).toEqual({ active: true, count: 2 });
    await http({ method: 'PUT', url: `/me/following/users/${c.id}`, headers: a.headers });

    const p = (await http({ method: 'GET', url: `/users/${b.id}`, headers: a.headers })).json();
    expect(p).toMatchObject({ followerCount: 2, isFollowing: true });
    expect((await http({ method: 'GET', url: `/users/${a.id}` })).json().followingCount).toBe(2);

    const list = await http({
      method: 'GET',
      url: '/me/following/users?limit=1',
      headers: a.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items.map((u: { id: string }) => u.id)).toEqual([c.id]);
    const next = (
      await http({
        method: 'GET',
        url: `/me/following/users?limit=1&cursor=${list.json().nextCursor}`,
        headers: a.headers,
      })
    ).json();
    expect(next.items.map((u: { id: string }) => u.id)).toEqual([b.id]);
    expect(next.nextCursor).toBeNull();

    expect(
      (
        await http({ method: 'DELETE', url: `/me/following/users/${b.id}`, headers: a.headers })
      ).json(),
    ).toEqual({ active: false, count: 1 });
    expect(
      (
        await http({ method: 'DELETE', url: `/me/following/users/${b.id}`, headers: a.headers })
      ).json(),
    ).toEqual({ active: false, count: 1 });
  });

  it("rad etishlar: o'ziga obuna, kirmagan, noto'g'ri id, yo'q/bloklangan foydalanuvchi", async () => {
    const self = await http({
      method: 'PUT',
      url: `/me/following/users/${a.id}`,
      headers: a.headers,
    });
    expect(self.statusCode).toBe(400);
    expect(self.json().code).toBe('CANNOT_FOLLOW_SELF');
    expect((await http({ method: 'PUT', url: `/me/following/users/${b.id}` })).statusCode).toBe(
      401,
    );
    expect((await http({ method: 'GET', url: '/me/following/users' })).statusCode).toBe(401);
    expect((await http({ method: 'GET', url: '/users/not-a-uuid' })).statusCode).toBe(400);
    expect(
      (await http({ method: 'GET', url: '/users/00000000-0000-4000-8000-000000000000' })).json()
        .code,
    ).toBe('USER_NOT_FOUND');
    expect(
      (await http({ method: 'GET', url: '/me/following/users?limit=1000', headers: a.headers }))
        .statusCode,
    ).toBe(400);

    await prisma.user.update({ where: { id: c.id }, data: { status: 'blocked' } });
    expect((await http({ method: 'GET', url: `/users/${c.id}` })).statusCode).toBe(404);
    expect(
      (await http({ method: 'PUT', url: `/me/following/users/${c.id}`, headers: b.headers }))
        .statusCode,
    ).toBe(404);
    // bloklangan foydalanuvchi ro'yxat va hisoblagichlarda ko'rinmaydi
    expect(
      (await http({ method: 'GET', url: '/me/following/users', headers: a.headers })).json().items,
    ).toEqual([]);
    expect((await http({ method: 'GET', url: `/users/${b.id}` })).json().followerCount).toBe(0);
  });
});
