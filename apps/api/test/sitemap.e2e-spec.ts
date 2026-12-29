/** `GET /sitemap*` — qidiruv tizimlari uchun katalog: faqat mehmon ko'radigan, bo'sh bo'lmagan sahifalar. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SITEMAP_PAGE_SIZE, sitemapIndexSchema, sitemapPageSchema } from '@zornavo/shared';
import { AdminFixture, bearer } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Sitemap API', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
  });
  after(async () => {
    await app.close();
  });

  const refs = async (type: string, page = 1) => {
    const r = await http({ method: 'GET', url: `/sitemap/${type}?page=${page}` });
    expect(r.statusCode).toBe(200);
    return sitemapPageSchema.parse(r.json()).items.map((i) => i.ref);
  };

  it("faqat ko'rinadigan trek va unga ega artist; qoralama, kelajakdagi reliz va bo'sh artist yo'q", async () => {
    const artist = await fx.artist('Sitemap Artist');
    const empty = await fx.artist('Bosh Artist');
    const live = await fx.track(artist.id, { status: 'published', title: 'Ochiq' });
    const draft = await fx.track(artist.id, { status: 'draft', title: 'Qoralama' });
    const future = await fx.track(artist.id, { status: 'published', title: 'Ertaga' });
    await fx.prisma.track.update({
      where: { id: future.id },
      data: { releaseAt: new Date(Date.now() + 86_400_000) },
    });

    const tracks = await refs('track');
    expect(tracks).toEqual([live.id]);
    expect(tracks).not.toContain(draft.id);
    const artists = await refs('artist');
    expect(artists).toEqual([artist.id]);
    expect(artists).not.toContain(empty.id);
    expect(await refs('track', 2)).toEqual([]);

    const idx = sitemapIndexSchema.parse((await http({ method: 'GET', url: '/sitemap' })).json());
    expect(idx.pageSize).toBe(SITEMAP_PAGE_SIZE);
    expect(idx.counts).toMatchObject({ track: 1, artist: 1, playlist: 0, video: 0 });
  });

  it("takedown qilingan trek ro'yxatdan darhol chiqadi (kesh tegi)", async () => {
    const staff = await fx.staff(
      '+998903000961',
      'catalog.read',
      'catalog.write',
      'moderation.takedown',
    );
    const [id] = await refs('track');
    const down = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${id}`,
      headers: bearer(staff.at),
      payload: { status: 'taken_down', takedownReason: 'policy_violation' },
    });
    expect(down.statusCode).toBe(200);
    expect(await refs('track')).toEqual([]);
    expect(await refs('artist')).toEqual([]);
  });

  it("noma'lum tur va noto'g'ri sahifa rad etiladi", async () => {
    expect((await http({ method: 'GET', url: '/sitemap/user' })).statusCode).toBe(400);
    expect((await http({ method: 'GET', url: '/sitemap/track?page=0' })).statusCode).toBe(400);
  });
});
