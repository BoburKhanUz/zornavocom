/**
 * I-3 (ACCEPTANCE-REPORT): studio "Tinglovchilar" davr bo'yicha NOYOB — 1 tinglovchi 2 trekda / 2 kunda = 1
 * (kunlik agregatlar yig'indisi emas). Firibgarlik va hisoblanmagan tinglashlar chiqariladi.
 */
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, phoneLogin } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const daysAgo = (n: number, hour = 0) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - n, hour));
};

describe('I-3: studio noyob tinglovchilar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let at = '';
  const ids = { artist: '', t1: '', t2: '' };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await prisma.$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('play_events', 3, 1)`);
    const owner = await phoneLogin(app, http, '+998907392001');
    at = owner.at;
    const artist = await prisma.artist.create({ data: { slug: 'uniq', name: 'Uniq' } });
    ids.artist = artist.id;
    await prisma.artistMember.create({
      data: { artistId: artist.id, userId: owner.userId, role: 'owner' },
    });
    const mk = (slug: string) =>
      prisma.track.create({
        data: {
          slug,
          title: slug,
          status: 'published',
          durationMs: 200_000,
          rightsHolderType: 'artist',
          ownerArtistId: artist.id,
          artists: { create: { artistId: artist.id, role: 'primary' } },
        },
      });
    const t1 = await mk('t-one');
    const t2 = await mk('t-two');
    Object.assign(ids, { t1: t1.id, t2: t2.id });
    const [u1, u2, fraud] = [randomUUID(), randomUUID(), randomUUID()];
    const play = (
      trackId: string,
      userId: string,
      when: Date,
      opts: { counted?: boolean; fraud?: boolean } = {},
    ) =>
      prisma.$executeRaw`INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, artist_id, rights_holder_type, rights_holder_id, duration_listened_ms, track_duration_ms, counted, fraud_flagged)
        VALUES (${when}, ${randomUUID()}::uuid, ${userId}::uuid, ${trackId}::uuid, ${artist.id}::uuid, 'artist', ${artist.id}::uuid, 60000, 200000, ${opts.counted ?? true}, ${opts.fraud ?? false})`;
    // 3-kun oldin: u1 t1+t2, u2 t1; 2-kun oldin: u1 t1+t2. Firibgar va hisoblanmagan tinglash chiqariladi.
    await play(t1.id, u1, daysAgo(3, 10));
    await play(t2.id, u1, daysAgo(3, 11));
    await play(t1.id, u2, daysAgo(3, 12));
    await play(t1.id, u1, daysAgo(2, 10));
    await play(t2.id, u1, daysAgo(2, 11));
    await play(t1.id, fraud, daysAgo(2, 12), { fraud: true });
    await play(t2.id, randomUUID(), daysAgo(2, 13), { counted: false });
    // Kunlik agregatlar (worker shunday yozadi): yig'indisi 5 bo'lardi.
    await prisma.dailyTrackStats.createMany({
      data: [
        { date: daysAgo(3), trackId: t1.id, plays: 2, uniqueListeners: 2 },
        { date: daysAgo(3), trackId: t2.id, plays: 1, uniqueListeners: 1 },
        { date: daysAgo(2), trackId: t1.id, plays: 1, uniqueListeners: 1 },
        { date: daysAgo(2), trackId: t2.id, plays: 1, uniqueListeners: 1 },
      ],
    });
  });

  after(async () => {
    await app.close();
  });

  it("jami, kunlik grafik va top treklar — noyob tinglovchilar (yig'indi emas)", async () => {
    const r = (
      await http({ method: 'GET', url: '/studio/artist/stats?range=7d', headers: bearer(at) })
    ).json();
    expect(r.totals.streams.value).toBe(5);
    expect(r.totals.listeners.value).toBe(2);
    const byDate = new Map(
      r.series.map((p: { date: string; listeners: number }) => [p.date, p.listeners]),
    );
    expect(byDate.get(daysAgo(3).toISOString().slice(0, 10))).toBe(2);
    expect(byDate.get(daysAgo(2).toISOString().slice(0, 10))).toBe(1);
    const top = new Map(
      r.topTracks.map((t: { id: string; listeners: number }) => [t.id, t.listeners]),
    );
    expect(top.get(ids.t1)).toBe(2);
    expect(top.get(ids.t2)).toBe(1);
    // Haftalik bo'lak ham noyob
    const wk = (
      await http({
        method: 'GET',
        url: '/studio/artist/stats?range=28d&granularity=week',
        headers: bearer(at),
      })
    ).json();
    expect(
      Math.max(...wk.series.map((p: { listeners: number }) => p.listeners)),
    ).toBeLessThanOrEqual(2);
    expect(wk.totals.listeners.value).toBe(2);
  });

  it("xom hodisalar yo'q davr: pastki chegara — eng katta kunlik trek qiymati (0 emas)", async () => {
    await prisma.dailyTrackStats.create({
      data: { date: daysAgo(20), trackId: ids.t1, plays: 9, uniqueListeners: 7 },
    });
    await flushRedis();
    const r = (
      await http({ method: 'GET', url: '/studio/artist/stats?range=28d', headers: bearer(at) })
    ).json();
    expect(r.totals.listeners.value).toBe(7);
  });
});
