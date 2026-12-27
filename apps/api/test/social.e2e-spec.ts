import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  makeCatalog,
  makeUser,
  setSetting,
  type CatalogFixture,
  type TestUser,
} from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Izohlar va ulashish', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let cat: CatalogFixture;
  let a: TestUser;
  let b: TestUser;
  let artistUser: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cat = await makeCatalog(app);
    a = await makeUser(app, { name: 'Ali' });
    b = await makeUser(app, { name: 'Vali' });
    artistUser = await makeUser(app, { name: 'Star', roles: ['listener', 'artist'] });
    await prisma.artistMember.create({
      data: { artistId: cat.artistId, userId: artistUser.id, role: 'owner' },
    });
  });

  after(async () => {
    await app.close();
  });

  const url = (t: string) => `/tracks/${t}/comments`;

  it("yaratish, ro'yxat (ochiq), javob, artist javobi, bildirishnoma", async () => {
    const t = cat.trackIds[0];
    const c = await http({
      method: 'POST',
      url: url(t),
      headers: a.headers,
      payload: { body: "Zo'r qo'shiq!", timestampMs: 30_000 },
    });
    expect(c.statusCode).toBe(201);
    const root = c.json();
    expect(root).toMatchObject({
      body: "Zo'r qo'shiq!",
      status: 'published',
      isOwn: true,
      isArtistReply: false,
      user: { id: a.id },
    });

    const reply = (
      await http({
        method: 'POST',
        url: url(t),
        headers: artistUser.headers,
        payload: { body: 'Rahmat!', parentId: root.id, asArtistId: cat.artistId },
      })
    ).json();
    expect(reply).toMatchObject({
      isArtistReply: true,
      parentId: root.id,
      rootId: root.id,
      artist: { id: cat.artistId },
    });
    // artist kabineti a'zosi bo'lmagan — artist nomidan yoza olmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: url(t),
          headers: b.headers,
          payload: { body: 'Soxta', asArtistId: cat.artistId },
        })
      ).statusCode,
    ).toBe(404);
    // artist trekda ishtirok etmagan
    await prisma.artistMember.create({ data: { artistId: cat.artist2Id, userId: artistUser.id } });
    expect(
      (
        await http({
          method: 'POST',
          url: url(t),
          headers: artistUser.headers,
          payload: { body: 'X', asArtistId: cat.artist2Id },
        })
      ).json().code,
    ).toBe('ARTIST_NOT_ON_TRACK');

    const list = await http({ method: 'GET', url: url(t) });
    expect(list.statusCode).toBe(200);
    expect(list.json().items.map((x: { id: string }) => x.id)).toEqual([root.id]);
    expect(list.json().items[0]).toMatchObject({ replyCount: 1, isOwn: false });
    const replies = (await http({ method: 'GET', url: `/comments/${root.id}/replies` })).json();
    expect(replies.items.map((x: { id: string }) => x.id)).toEqual([reply.id]);
    expect((await prisma.track.findUnique({ where: { id: t } }))!.commentCount).toBe(2);

    const n = await prisma.notification.findMany({
      where: { userId: a.id, type: 'comment_reply' },
    });
    expect(n).toHaveLength(1);
  });

  it("layk, o'chirish — faqat o'zinikini (IDOR)", async () => {
    const t = cat.trackIds[1];
    const c = (
      await http({ method: 'POST', url: url(t), headers: a.headers, payload: { body: 'Salom' } })
    ).json();
    expect(
      (await http({ method: 'PUT', url: `/comments/${c.id}/like`, headers: b.headers })).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (await http({ method: 'PUT', url: `/comments/${c.id}/like`, headers: b.headers })).json(),
    ).toEqual({ active: true, count: 1 });
    expect(
      (await http({ method: 'GET', url: url(t), headers: b.headers })).json().items[0].liked,
    ).toBe(true);
    expect(
      (await http({ method: 'DELETE', url: `/comments/${c.id}/like`, headers: b.headers })).json(),
    ).toEqual({ active: false, count: 0 });
    expect(
      (await http({ method: 'DELETE', url: `/comments/${c.id}`, headers: b.headers })).statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'DELETE', url: `/comments/${c.id}`, headers: a.headers })).json(),
    ).toEqual({ deleted: true });
    expect((await http({ method: 'GET', url: url(t) })).json().items).toEqual([]);
    expect((await prisma.track.findUnique({ where: { id: t } }))!.commentCount).toBe(0);
  });

  it("so'kinish filtri, oldindan moderatsiya, pending faqat muallifga", async () => {
    const t = cat.trackIds[2];
    await setSetting(app, 'comment_blocked_words', ["yomonso'z"]);
    const p = (
      await http({
        method: 'POST',
        url: url(t),
        headers: a.headers,
        payload: { body: "Bu YOMONSO'Z gap" },
      })
    ).json();
    expect(p.status).toBe('pending');
    expect(
      (await http({ method: 'GET', url: url(t), headers: a.headers }))
        .json()
        .items.map((x: { id: string }) => x.id),
    ).toEqual([p.id]);
    expect((await http({ method: 'GET', url: url(t), headers: b.headers })).json().items).toEqual(
      [],
    );
    expect(
      await prisma.moderationItem.count({ where: { targetType: 'comment', targetId: p.id } }),
    ).toBe(1);
    await setSetting(app, 'comment_profanity_action', 'reject');
    expect(
      (
        await http({
          method: 'POST',
          url: url(t),
          headers: a.headers,
          payload: { body: "yomonso'z" },
        })
      ).json().code,
    ).toBe('COMMENT_PROFANITY');
    await setSetting(app, 'comment_blocked_words', []);
    await setSetting(app, 'comment_premoderation', true);
    expect(
      (
        await http({ method: 'POST', url: url(t), headers: b.headers, payload: { body: 'Oddiy' } })
      ).json().status,
    ).toBe('pending');
    await setSetting(app, 'comment_premoderation', false);
  });

  it("shikoyat (takrorlanmaydi), ban, o'chirilgan izohlar, limit, validatsiya", async () => {
    const t = cat.trackIds[3];
    const c = (
      await http({
        method: 'POST',
        url: url(t),
        headers: a.headers,
        payload: { body: 'Shikoyat uchun' },
      })
    ).json();
    const r1 = (
      await http({
        method: 'POST',
        url: `/comments/${c.id}/report`,
        headers: b.headers,
        payload: { reason: 'spam' },
      })
    ).json();
    expect(r1.created).toBe(true);
    const r2 = (
      await http({
        method: 'POST',
        url: `/comments/${c.id}/report`,
        headers: b.headers,
        payload: { reason: 'spam' },
      })
    ).json();
    expect(r2).toEqual({ reportId: r1.reportId, created: false });
    expect(
      (
        await http({
          method: 'POST',
          url: `/comments/${c.id}/report`,
          headers: b.headers,
          payload: { reason: 'nonsense' },
        })
      ).statusCode,
    ).toBe(400);

    await prisma.track.update({ where: { id: t }, data: { commentsEnabled: false } });
    expect(
      (
        await http({ method: 'POST', url: url(t), headers: a.headers, payload: { body: 'X' } })
      ).json().code,
    ).toBe('COMMENTS_DISABLED');
    await prisma.track.update({ where: { id: t }, data: { commentsEnabled: true } });

    await prisma.userBan.create({ data: { userId: b.id, scope: 'comments', reason: 'test' } });
    expect(
      (
        await http({ method: 'POST', url: url(t), headers: b.headers, payload: { body: 'X' } })
      ).json().code,
    ).toBe('COMMENTS_BANNED');

    await setSetting(app, 'comment_rate_limit_per_hour', 2);
    await http({
      method: 'POST',
      url: url(t),
      headers: artistUser.headers,
      payload: { body: '1' },
    });
    await http({
      method: 'POST',
      url: url(t),
      headers: artistUser.headers,
      payload: { body: '2' },
    });
    const lim = await http({
      method: 'POST',
      url: url(t),
      headers: artistUser.headers,
      payload: { body: '3' },
    });
    expect(lim.statusCode).toBe(429);
    expect(lim.json().code).toBe('COMMENT_RATE_LIMIT');
    await setSetting(app, 'comment_rate_limit_per_hour', 1000);

    expect(
      (await http({ method: 'POST', url: url(t), headers: a.headers, payload: { body: '   ' } }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: url(t),
          headers: a.headers,
          payload: { body: 'x'.repeat(2001) },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await http({ method: 'POST', url: url(t), payload: { body: 'anon' } })).statusCode,
    ).toBe(401);
    // HTML matn sifatida saqlanadi (render klientda escape qilinadi)
    expect(
      (
        await http({
          method: 'POST',
          url: url(cat.trackIds[0]),
          headers: a.headers,
          payload: { body: '<script>x</script>' },
        })
      ).json().body,
    ).toBe('<script>x</script>');
  });

  it("ulashish: OG metama'lumot, qisqa havola, maxfiy pleylist yopiq", async () => {
    const meta = await http({ method: 'GET', url: `/share/track/${cat.trackIds[0]}` });
    expect(meta.statusCode).toBe(200);
    expect(meta.json()).toMatchObject({
      type: 'track',
      id: cat.trackIds[0],
      url: `http://localhost:3000/track/${cat.trackIds[0]}`,
      durationSec: 180,
    });
    expect(meta.json().subtitle).toContain('Artist');
    expect((await http({ method: 'GET', url: `/share/album/${cat.albumId}` })).json().type).toBe(
      'album',
    );
    expect(
      (await http({ method: 'GET', url: `/share/artist/${cat.artistId}` })).json().title,
    ).toContain('Artist');
    expect((await http({ method: 'GET', url: `/share/video/${cat.albumId}` })).statusCode).toBe(
      400,
    );

    const priv = (
      await http({
        method: 'POST',
        url: '/playlists',
        headers: a.headers,
        payload: { title: 'Sir' },
      })
    ).json();
    expect((await http({ method: 'GET', url: `/share/playlist/${priv.id}` })).statusCode).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: '/shares',
          headers: a.headers,
          payload: { targetType: 'playlist', targetId: priv.id },
        })
      ).statusCode,
    ).toBe(404);
    await http({
      method: 'PATCH',
      url: `/playlists/${priv.id}`,
      headers: a.headers,
      payload: { isPublic: true },
    });
    expect((await http({ method: 'GET', url: `/share/playlist/${priv.id}` })).json().subtitle).toBe(
      'Ali',
    );

    const s = await http({
      method: 'POST',
      url: '/shares',
      headers: a.headers,
      payload: { targetType: 'track', targetId: cat.trackIds[0], channel: 'telegram' },
    });
    expect(s.statusCode).toBe(201);
    const link = s.json();
    expect(link.shortCode).toMatch(/^[0-9A-Za-z]{8}$/);
    expect(link.url).toBe(`http://localhost:3000/s/${link.shortCode}`);
    const res = (await http({ method: 'GET', url: `/s/${link.shortCode}` })).json();
    expect(res).toEqual({
      targetType: 'track',
      targetId: cat.trackIds[0],
      path: `/track/${cat.trackIds[0]}`,
      url: `http://localhost:3000/track/${cat.trackIds[0]}`,
    });
    expect(
      (await prisma.share.findUnique({ where: { shortCode: link.shortCode } }))!.clickCount,
    ).toBe(1);
    expect((await http({ method: 'GET', url: '/s/nope' })).statusCode).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: '/shares',
          payload: { targetType: 'track', targetId: cat.trackIds[0] },
        })
      ).statusCode,
    ).toBe(401);
  });
});
