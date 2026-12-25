/**
 * Katalog keshi invalidatsiyasi (CatalogInvalidationService): admin tahriri va takedown tinglovchi sahifalari
 * (`/tracks/:id`, slug orqali ham), artist sahifasi va qidiruvda DARHOL ko'rinadi — kesh TTL'ini (120 s / 60 s)
 * kutmasdan. Kesh Redis'da haqiqiy (TEST_REDIS_URL), qidiruv — DB zaxirasi (Meili yo'q).
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("Katalog keshi: tahrir/takedown darhol ko'rinadi", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let cat: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    cat = await fx.staff('+998903000951', 'catalog.read', 'catalog.write', 'moderation.takedown');
  });

  after(async () => {
    await app.close();
  });

  const ids = (r: { json: () => { tracks: { id: string }[] } }) => r.json().tracks.map((t) => t.id);

  it('tahrir va takedown/tiklash: trek, slug, artist sahifasi va qidiruv', async () => {
    const artist = await fx.artist('Keshli Artist');
    const t = await fx.track(artist.id, { status: 'published', title: 'Zumrad Tonggi' });

    // Keshni isitamiz (har biri Redis'ga yoziladi).
    const d1 = await http({ method: 'GET', url: `/tracks/${t.id}` });
    expect(d1.statusCode).toBe(200);
    expect(d1.json().title).toBe('Zumrad Tonggi');
    expect((await http({ method: 'GET', url: `/tracks/${t.slug}` })).statusCode).toBe(200);
    const a1 = await http({ method: 'GET', url: `/artists/${artist.id}` });
    expect(a1.json().topTracks.map((x: { title: string }) => x.title)).toContain('Zumrad Tonggi');
    const s1 = await http({ method: 'GET', url: '/search?q=zumrad&type=track' });
    expect(s1.statusCode).toBe(200);
    expect(ids(s1)).toContain(t.id);
    // Kesh haqiqatan ishlayapti: DB'ni chetlab o'zgartirsak, eski qiymat qaytadi.
    await fx.prisma.track.update({ where: { id: t.id }, data: { version: 'bypass' } });
    expect((await http({ method: 'GET', url: `/tracks/${t.id}` })).json().title).toBe(
      'Zumrad Tonggi',
    );
    await fx.prisma.track.update({ where: { id: t.id }, data: { version: null } });

    // Metama'lumot tahriri → darhol yangi nom (trek, artist sahifasi).
    const edit = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t.id}`,
      headers: bearer(cat.at),
      payload: { title: 'Zumrad Kechasi' },
    });
    expect(edit.statusCode).toBe(200);
    expect((await http({ method: 'GET', url: `/tracks/${t.id}` })).json().title).toBe(
      'Zumrad Kechasi',
    );
    const a2 = await http({ method: 'GET', url: `/artists/${artist.id}` });
    expect(a2.json().topTracks.map((x: { title: string }) => x.title)).toEqual(['Zumrad Kechasi']);

    // Takedown → tafsilot (ID va slug), artist sahifasi va qidiruvdan darhol yo'qoladi.
    const down = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t.id}`,
      headers: bearer(cat.at),
      payload: { status: 'taken_down', takedownReason: 'policy_violation' },
    });
    expect(down.statusCode).toBe(200);
    expect((await http({ method: 'GET', url: `/tracks/${t.id}` })).statusCode).toBe(404);
    expect((await http({ method: 'GET', url: `/tracks/${t.slug}` })).statusCode).toBe(404);
    expect((await http({ method: 'GET', url: `/artists/${artist.id}` })).json().topTracks).toEqual(
      [],
    );
    const s2 = await http({ method: 'GET', url: '/search?q=zumrad&type=track' });
    expect(s2.statusCode).toBe(200);
    expect(ids(s2)).not.toContain(t.id);

    // Tiklash → darhol qaytadi.
    const back = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t.id}`,
      headers: bearer(cat.at),
      payload: { status: 'published' },
    });
    expect(back.statusCode).toBe(200);
    expect((await http({ method: 'GET', url: `/tracks/${t.id}` })).statusCode).toBe(200);
    expect(ids(await http({ method: 'GET', url: '/search?q=zumrad&type=track' }))).toContain(t.id);
  });

  it('artist takedown: artist sahifasi darhol 404, boshqa artistlar keshi tegilmaydi', async () => {
    const a = await fx.artist('Olinadigan Artist');
    const b = await fx.artist('Qoladigan Artist');
    await fx.track(a.id, { status: 'published', title: 'Birinchi Qoshiq' });
    expect((await http({ method: 'GET', url: `/artists/${a.id}` })).statusCode).toBe(200);
    expect((await http({ method: 'GET', url: `/artists/${b.id}` })).statusCode).toBe(200);
    // b uchun DB'ni chetlab o'zgartiramiz: obyekt tegi tufayli b keshi saqlanib qolishi kerak (butun katalog tozalanmaydi).
    await fx.prisma.artist.update({ where: { id: b.id }, data: { bio: 'bypass' } });
    const r = await http({
      method: 'PATCH',
      url: `/admin/catalog/artists/${a.id}`,
      headers: bearer(cat.at),
      payload: { status: 'taken_down' },
    });
    expect(r.statusCode).toBe(200);
    expect((await http({ method: 'GET', url: `/artists/${a.id}` })).statusCode).toBe(404);
    expect((await http({ method: 'GET', url: `/artists/${b.id}` })).json().bio).toBeNull();
  });
});
