import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  makeCatalog,
  makeUser,
  setSetting,
  type CatalogFixture,
  type TestUser,
} from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Tinglash hodisalari va tarix', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let cat: CatalogFixture;
  let u: TestUser;
  let v: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cat = await makeCatalog(app);
    u = await makeUser(app, { name: 'Listener' });
    v = await makeUser(app, { name: 'Other' });
  });

  after(async () => {
    await app.close();
  });

  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

  it('paket: idempotent, oyna, hisoblash, snapshot', async () => {
    const e1 = {
      clientEventId: randomUUID(),
      trackId: cat.trackIds[0],
      occurredAt: ago(600_000),
      durationListenedMs: 120_000,
      source: 'album',
      contextType: 'album',
      contextId: cat.albumId,
    };
    const e2 = {
      clientEventId: randomUUID(),
      trackId: cat.trackIds[1],
      occurredAt: ago(400_000),
      durationListenedMs: 10_000,
      source: 'search',
      skipped: true,
    };
    const old = {
      clientEventId: randomUUID(),
      trackId: cat.trackIds[2],
      occurredAt: ago(15 * 86_400_000),
      durationListenedMs: 60_000,
    };
    const missing = {
      clientEventId: randomUUID(),
      trackId: '01a29e04-0000-7000-8000-000000000000',
      occurredAt: ago(1000),
      durationListenedMs: 60_000,
    };
    const r = await http({
      method: 'POST',
      url: '/plays',
      headers: u.headers,
      payload: { events: [e1, e2, old, missing] },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({
      accepted: 2,
      duplicates: 0,
      counted: 1,
      rejected: [
        { index: 2, clientEventId: old.clientEventId, code: 'PLAY_TIMESTAMP_OUT_OF_RANGE' },
        { index: 3, clientEventId: missing.clientEventId, code: 'TRACK_NOT_FOUND' },
      ],
    });
    // qayta yuborish — dublikat
    const again = (
      await http({
        method: 'POST',
        url: '/plays',
        headers: u.headers,
        payload: { events: [e1, e2] },
      })
    ).json();
    expect(again).toMatchObject({ accepted: 0, duplicates: 2, counted: 0 });

    const rows = await prisma.playEvent.findMany({
      where: { userId: u.id },
      orderBy: { occurredAt: 'asc' },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      trackId: cat.trackIds[0],
      counted: true,
      albumId: cat.albumId,
      artistId: cat.artistId,
      rightsHolderType: 'artist',
      rightsHolderId: cat.artistId,
      source: 'album',
      isPremium: true, // all_free_mode default
      platform: 'android',
    });
    expect(rows[0].deviceId).toBeTruthy();
    expect(rows[0].ip).toBeTruthy();
    expect(rows[1]).toMatchObject({ counted: false, notCountedReason: 'too_short', skipped: true });
    expect((await prisma.track.findUnique({ where: { id: cat.trackIds[0] } }))!.playCount).toBe(1n);
  });

  it('web shakli: bitta hodisa (listenedSec), min_play_seconds sozlamadan', async () => {
    await setSetting(app, 'min_play_seconds', 60);
    const r = (
      await http({
        method: 'POST',
        url: '/plays',
        headers: u.headers,
        payload: { trackId: cat.trackIds[2], source: 'library', listenedSec: 45 },
      })
    ).json();
    expect(r).toMatchObject({ accepted: 1, counted: 0 });
    await setSetting(app, 'min_play_seconds', 30);
    const r2 = (
      await http({
        method: 'POST',
        url: '/plays',
        headers: u.headers,
        payload: { trackId: cat.trackIds[2], source: 'library', listenedSec: 45 },
      })
    ).json();
    expect(r2).toMatchObject({ accepted: 1, counted: 1 });
  });

  it('firibgarlik signallari: bot UA, davomiylikdan oshish, tez takrorlash', async () => {
    const bot = (
      await http({
        method: 'POST',
        url: '/plays',
        headers: { ...v.headers, 'user-agent': 'python-requests/2.31' },
        payload: { trackId: cat.trackIds[3], listenedSec: 100 },
      })
    ).json();
    expect(bot).toMatchObject({ accepted: 1, counted: 0 });
    const long = (
      await http({
        method: 'POST',
        url: '/plays',
        headers: v.headers,
        payload: {
          trackId: cat.trackIds[3],
          durationListenedMs: 900_000,
          occurredAt: ago(3_600_000),
        },
      })
    ).json();
    expect(long).toMatchObject({ accepted: 1, counted: 0 });
    await setSetting(app, 'play_fraud_max_repeats_per_hour', 2);
    const events = [0, 1, 2].map((i) => ({
      clientEventId: randomUUID(),
      trackId: cat.trackIds[2],
      durationListenedMs: 170_000,
      occurredAt: ago(3_000_000 - i * 200_000),
    }));
    const rep = (
      await http({ method: 'POST', url: '/plays', headers: v.headers, payload: { events } })
    ).json();
    expect(rep).toMatchObject({ accepted: 3, counted: 2 });
    const flags = await prisma.fraudFlag.findMany({ where: { targetType: 'play_event' } });
    expect(flags.map((f) => f.rule).sort()).toEqual([
      'bot_ua',
      'duration_exceeds_track',
      'rapid_repeat',
    ]);
    expect(flags.every((f) => f.targetId && f.targetOccurredAt && f.excludeFromRoyalty)).toBe(true);
    const flagged = await prisma.playEvent.findMany({
      where: { userId: v.id, fraudFlagged: true },
    });
    expect(flagged).toHaveLength(3);
    expect(flagged.find((f) => f.notCountedReason === 'rate_limited')).toBeTruthy();
    await setSetting(app, 'play_fraud_max_repeats_per_hour', 12);
  });

  it('validatsiya va avtorizatsiya', async () => {
    expect(
      (
        await http({
          method: 'POST',
          url: '/plays',
          payload: { trackId: cat.trackIds[0], listenedSec: 40 },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/plays',
          headers: u.headers,
          payload: { trackId: cat.trackIds[0] },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await http({ method: 'POST', url: '/plays', headers: u.headers, payload: { events: [] } }))
        .statusCode,
    ).toBe(400);
    const many = Array.from({ length: 201 }, () => ({ trackId: cat.trackIds[0], listenedSec: 40 }));
    expect(
      (await http({ method: 'POST', url: '/plays', headers: u.headers, payload: { events: many } }))
        .statusCode,
    ).toBe(400);
  });

  it("yaqinda tinglangan: tartib, faqat o'ziniki, tozalash", async () => {
    const h = (await http({ method: 'GET', url: '/me/history', headers: u.headers })).json();
    expect(h.items.length).toBeGreaterThanOrEqual(3);
    const times = h.items.map((i: { playedAt: string }) => i.playedAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(h.items.every((i: { track: { id: string } }) => cat.trackIds.includes(i.track.id))).toBe(
      true,
    );
    // boshqa foydalanuvchining tarixi aralashmaydi
    const hv = (await http({ method: 'GET', url: '/me/history', headers: v.headers })).json();
    expect(
      hv.items.every((i: { track: { id: string } }) =>
        [cat.trackIds[2], cat.trackIds[3]].includes(i.track.id),
      ),
    ).toBe(true);
    // sahifalash
    const p1 = (
      await http({ method: 'GET', url: '/me/history?limit=1', headers: u.headers })
    ).json();
    const p2 = (
      await http({
        method: 'GET',
        url: `/me/history?limit=1&cursor=${p1.nextCursor}`,
        headers: u.headers,
      })
    ).json();
    expect(p2.items[0].playedAt <= p1.items[0].playedAt).toBe(true);

    const cleared = await http({ method: 'DELETE', url: '/me/history', headers: u.headers });
    expect(cleared.statusCode).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/me/history', headers: u.headers })).json().items,
    ).toEqual([]);
    // hodisalar royalti uchun saqlanadi
    expect(await prisma.playEvent.count({ where: { userId: u.id } })).toBeGreaterThan(0);
    // tozalashdan keyingi tinglash ko'rinadi
    // (occurredAt berilmasa = hozir − tinglangan vaqt, ya'ni tozalashdan oldin boshlangan)
    await http({
      method: 'POST',
      url: '/plays',
      headers: u.headers,
      payload: { trackId: cat.trackIds[1], listenedSec: 50 },
    });
    expect(
      (await http({ method: 'GET', url: '/me/history', headers: u.headers })).json().items,
    ).toHaveLength(0);
    await http({
      method: 'POST',
      url: '/plays',
      headers: u.headers,
      payload: {
        trackId: cat.trackIds[1],
        listenedSec: 50,
        occurredAt: new Date(Date.now() + 1000).toISOString(),
      },
    });
    expect(
      (await http({ method: 'GET', url: '/me/history', headers: u.headers })).json().items,
    ).toHaveLength(1);
  });

  it("shaxsiy seans: tinglash yoziladi, lekin tarixda ko'rinmaydi", async () => {
    const on = await http({
      method: 'PATCH',
      url: '/me',
      headers: v.headers,
      payload: { privateSession: true },
    });
    expect(on.statusCode).toBe(200);
    expect(on.json().preferences).toMatchObject({ privateSession: true });
    const before = (await http({ method: 'GET', url: '/me/history', headers: v.headers })).json()
      .items.length;
    await http({
      method: 'POST',
      url: '/plays',
      headers: v.headers,
      payload: {
        trackId: cat.trackIds[0],
        listenedSec: 50,
        occurredAt: new Date(Date.now() + 500).toISOString(),
      },
    });
    expect(
      await prisma.playEvent.count({ where: { userId: v.id, trackId: cat.trackIds[0] } }),
    ).toBe(1);
    expect(
      (await http({ method: 'GET', url: '/me/history', headers: v.headers })).json().items.length,
    ).toBe(before);
    await new Promise((r) => setTimeout(r, 600));
    const off = (
      await http({
        method: 'PATCH',
        url: '/me',
        headers: v.headers,
        payload: { privateSession: false },
      })
    ).json();
    expect(off.preferences.privateSession).toBe(false);
    expect(
      (await http({ method: 'GET', url: '/me/history', headers: v.headers })).json().items.length,
    ).toBe(before);
    await http({
      method: 'POST',
      url: '/plays',
      headers: v.headers,
      payload: {
        trackId: cat.trackIds[1],
        listenedSec: 50,
        occurredAt: new Date(Date.now() + 1000).toISOString(),
      },
    });
    expect(
      (await http({ method: 'GET', url: '/me/history', headers: v.headers })).json().items.length,
    ).toBe(before + 1);
  });
});
