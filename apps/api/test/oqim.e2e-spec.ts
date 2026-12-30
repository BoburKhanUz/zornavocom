/**
 * Oqim ("Mening to'lqinim"): sessiya, real vaqtdagi moslashuv (fikr-mulohaza keyingi to'plamni o'zgartiradi),
 * filtrlar (til, faoliyat, explicit), filtrlarni bo'shatish, IDOR (boshqa foydalanuvchi sessiyasi — 404),
 * doimiy "yoqmadi" (radio ham chiqaradi), kirish rejimlari (premium / tuning_premium / all + all_free_mode),
 * admin teglari, play source 'oqim'.
 */
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import {
  OQIM_CONFIG_DEFAULT,
  dislikesPageSchema,
  oqimBatchSchema,
  oqimPreferencesSchema,
  playerEntitlementsSchema,
  radioBatchSchema,
  type OqimBatch,
} from '@zornavo/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { OqimService } from '../src/recommendations/oqim/oqim.service';
import { RecommendationsService } from '../src/recommendations/recommendations.service';
import { SettingsService } from '../src/settings/settings.service';
import { bearer, grantPermissions, makeUser } from './discovery-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Oqim', () => {
  let app: NestFastifyApplication;
  let raw: Inject;
  let prisma: PrismaService;
  let settings: SettingsService;
  type U = { id: string; token: string };
  let alice: U;
  let bob: U;
  let kid: U;
  let free: U;
  let admin: U;
  const artists: Record<'A' | 'B' | 'C' | 'D', { id: string; tracks: string[] }> = {} as never;
  let explicitTrack: string;
  let ipSeq = 0;
  const http: Inject = (opts) =>
    raw({ remoteAddress: `10.77.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`, ...opts });
  const artistOf = (trackId: string) =>
    (Object.keys(artists) as (keyof typeof artists)[]).find((k) =>
      artists[k].tracks.includes(trackId),
    )!;
  const start = async (u: U, s: object = {}) => {
    const r = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(u.token),
      payload: { settings: s },
    });
    expect([r.statusCode, r.json().code]).toEqual([200, undefined]);
    return oqimBatchSchema.parse(r.json());
  };
  const next = async (u: U, sid: string) =>
    oqimBatchSchema.parse(
      (await http({ method: 'GET', url: `/oqim/${sid}/next`, headers: bearer(u.token) })).json(),
    );
  const feedback = (u: U, sid: string, trackId: string, kind: string, positionMs = 0) =>
    http({
      method: 'POST',
      url: `/oqim/${sid}/feedback`,
      headers: bearer(u.token),
      payload: { trackId, kind, positionMs },
    });

  before(async () => {
    await flushRedis();
    app = await bootApp();
    raw = injector(app);
    prisma = app.get(PrismaService);
    settings = app.get(SettingsService);
    await resetDb(prisma);
    alice = await makeUser(app, 'Alice');
    bob = await makeUser(app, 'Bob');
    kid = await makeUser(app, 'Kid', { hideExplicit: true });
    free = await makeUser(app, 'Free');
    admin = await makeUser(app, 'Admin', { roles: ['listener', 'staff'], mfa: true });
    await grantPermissions(app, admin.id, ['catalog.read', 'catalog.write', 'ops.manage']);
    const premiumUntil = new Date(Date.now() + 30 * 86_400_000);
    await prisma.user.updateMany({
      where: { id: { in: [alice.id, bob.id, kid.id] } },
      data: { premiumUntil },
    });

    const genre = await prisma.genre.create({
      data: { slug: 'pop', nameI18n: { 'uz-Latn': 'Pop' } },
    });
    const sport = await prisma.mood.create({
      data: { slug: 'sport', nameI18n: { 'uz-Latn': 'Sport' } },
    });
    const past = new Date(Date.now() - 5 * 86_400_000);
    const spec = {
      A: { lang: 'ru', energy: 0.9, tempo: 140, plays: 5000 },
      B: { lang: 'uz', energy: 0.8, tempo: 128, plays: 4000 },
      C: { lang: 'uz', energy: 0.2, tempo: 80, plays: 3000 },
      D: { lang: 'uz', energy: 0.25, tempo: 75, plays: 2000 },
    } as const;
    let seq = 0;
    for (const key of ['A', 'B', 'C', 'D'] as const) {
      const a = await prisma.artist.create({
        data: { slug: `art-${key.toLowerCase()}`, name: `Artist ${key}` },
      });
      artists[key] = { id: a.id, tracks: [] };
      for (let i = 0; i < 6; i++) {
        const t = await prisma.track.create({
          data: {
            slug: `oq-${++seq}`,
            title: `${key} qo'shiq ${i + 1}`,
            durationMs: 200_000,
            status: 'published',
            publishedAt: past,
            genreId: genre.id,
            language: spec[key].lang,
            explicit: key === 'B' && i === 0,
            playCount: BigInt(spec[key].plays - i),
            rightsHolderType: 'artist',
            ownerArtistId: a.id,
            artists: { create: { artistId: a.id, role: 'primary', position: 0 } },
            audioFeatures: {
              create: {
                energy: spec[key].energy,
                tempoBpm: spec[key].tempo,
                instrumentalHint: 0.1,
                speechHint: 0.2,
              },
            },
          },
        });
        artists[key].tracks.push(t.id);
        if (key === 'B')
          await prisma.trackMood.create({ data: { trackId: t.id, moodId: sport.id } });
      }
    }
    explicitTrack = artists.B.tracks[0];
  });

  beforeEach(async () => {
    await settings.set('all_free_mode', false);
    await settings.set('welcome_trial_days', 0); // bepul foydalanuvchi — xush kelibsiz Premium sinovisiz
    await settings.set('oqim_access', 'premium');
    await settings.set('oqim_config', {
      ...OQIM_CONFIG_DEFAULT,
      startBatchSize: 5,
      batchSize: 5,
      maxPerArtistPerBatch: 5,
      jitter: 0,
      minMatches: 2,
    });
  });

  after(async () => {
    await app.close();
  });

  it('autentifikatsiyasiz — 401; validatsiya — 400', async () => {
    expect((await http({ method: 'POST', url: '/oqim/start', payload: {} })).statusCode).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/oqim/start',
          headers: bearer(alice.token),
          payload: { settings: { activity: 'dance' } },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/oqim/start',
          headers: bearer(alice.token),
          payload: { settings: { extra: 1 } },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("start: to'plam, takrorsiz, ketma-ket bir artist yo'q; oxirgi sozlama saqlanadi", async () => {
    const b1 = await start(alice, { familiarity: 'popular', moods: ['energetic'] });
    expect(b1.tracks).toHaveLength(5);
    const b2 = await next(alice, b1.sessionId);
    const all = [...b1.tracks, ...b2.tracks].map((t) => t.id);
    expect(new Set(all).size).toBe(all.length);
    for (const b of [b1, b2])
      for (let i = 1; i < b.tracks.length; i++)
        expect(artistOf(b.tracks[i].id)).not.toBe(artistOf(b.tracks[i - 1].id));
    const prefs = oqimPreferencesSchema.parse(
      (
        await http({ method: 'GET', url: '/oqim/preferences', headers: bearer(alice.token) })
      ).json(),
    );
    expect(prefs.settings).toEqual({
      activity: null,
      familiarity: 'popular',
      moods: ['energetic'],
      languages: [],
    });
  });

  it('shaxsiy tavsiyalar oʻchirilsa: toʻlqin tarix va xatti-harakatni ishlatmaydi, «yoqmadi» ishlaydi', async () => {
    const recs = app.get(RecommendationsService);
    const oqim = app.get(OqimService);
    const reads = [
      mock.method(recs, 'seeds'),
      mock.method(recs, 'playedSet'),
      mock.method(oqim as unknown as { topArtists(): Promise<string[]> }, 'topArtists'),
    ];
    const count = () => reads.reduce((n, m) => n + m.mock.callCount(), 0);
    const toggle = (personalizedRecommendations: boolean) =>
      http({
        method: 'PATCH',
        url: '/me',
        headers: bearer(bob.token),
        payload: { personalizedRecommendations },
      });
    try {
      const on = await start(bob);
      await feedback(bob, on.sessionId, on.tracks[0].id, 'skip', 1_000);
      expect(Object.keys(await oqim.weights(bob.id, on.sessionId)).length).toBeGreaterThan(0);
      expect(count()).toBeGreaterThan(0);

      expect((await toggle(false)).statusCode).toBe(200);
      reads.forEach((m) => m.mock.resetCalls());
      // Ochiq sessiya ham darhol bo'ysunadi, yangisi ham ishlaydi
      expect((await next(bob, on.sessionId)).tracks.length).toBeGreaterThan(0);
      const off = await start(bob);
      expect(off.tracks).toHaveLength(5);
      await feedback(bob, off.sessionId, off.tracks[0].id, 'skip', 1_000);
      await feedback(bob, off.sessionId, off.tracks[1].id, 'complete', 200_000);
      expect(await oqim.weights(bob.id, off.sessionId)).toEqual({});
      const d = await feedback(bob, off.sessionId, off.tracks[2].id, 'dislike');
      expect(d.json()).toMatchObject({ excluded: true });
      const more = await next(bob, off.sessionId);
      expect(more.tracks.length).toBeGreaterThan(0);
      expect(more.tracks.map((t) => t.id)).not.toContain(off.tracks[2].id);
      expect(count()).toBe(0);
    } finally {
      reads.forEach((m) => m.mock.restore());
      await toggle(true);
      await prisma.userTrackDislike.deleteMany({ where: { userId: bob.id } });
    }
  });

  it("moslashuv: dislike + erta skip artistni keyingi to'plamdan chiqaradi; dislike doimiy", async () => {
    const b1 = await start(alice);
    const aTracks = b1.tracks.filter((t) => artistOf(t.id) === 'A');
    expect(aTracks.length).toBeGreaterThanOrEqual(2); // eng mashhur artist
    const d = await feedback(alice, b1.sessionId, aTracks[0].id, 'dislike');
    expect(d.json()).toEqual({ accepted: true, excluded: true, earlySkip: false });
    const s = await feedback(alice, b1.sessionId, aTracks[1].id, 'skip', 5_000);
    expect(s.json()).toMatchObject({ earlySkip: true });
    const b2 = await next(alice, b1.sessionId);
    expect(b2.tracks.length).toBeGreaterThan(0);
    expect(b2.tracks.filter((t) => artistOf(t.id) === 'A')).toEqual([]);
    expect(
      await prisma.userTrackDislike.count({ where: { userId: alice.id, trackId: aTracks[0].id } }),
    ).toBe(1);
    // Takroriy yuborish og'irlikni qayta o'zgartirmaydi.
    expect((await feedback(alice, b1.sessionId, aTracks[0].id, 'dislike')).statusCode).toBe(200);

    // Doimiy dislike: yangi sessiyada ham, radioda ham yo'q.
    const b3 = await start(alice);
    const b4 = await next(alice, b3.sessionId);
    expect([...b3.tracks, ...b4.tracks].map((t) => t.id)).not.toContain(aTracks[0].id);
    const radio = radioBatchSchema.parse(
      (
        await http({
          method: 'POST',
          url: '/radio',
          headers: bearer(alice.token),
          payload: { seedType: 'artist', seedId: artists.A.id, limit: 30 },
        })
      ).json(),
    );
    expect(radio.tracks.map((t) => t.id)).not.toContain(aTracks[0].id);

    const list = dislikesPageSchema.parse(
      (await http({ method: 'GET', url: '/me/dislikes', headers: bearer(alice.token) })).json(),
    );
    expect(list.items.map((x) => x.track.id)).toEqual([aTracks[0].id]);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/me/dislikes/${aTracks[0].id}`,
          headers: bearer(alice.token),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      dislikesPageSchema.parse(
        (await http({ method: 'GET', url: '/me/dislikes', headers: bearer(alice.token) })).json(),
      ).items,
    ).toEqual([]);
    expect(
      (
        await http({
          method: 'PUT',
          url: `/me/dislikes/${artists.D.tracks[0]}`,
          headers: bearer(alice.token),
        })
      ).json(),
    ).toEqual({ active: true });
    expect(
      (await prisma.userTrackDislike.findFirstOrThrow({ where: { userId: alice.id } })).source,
    ).toBe('menu');
    await prisma.userTrackDislike.deleteMany({ where: { userId: alice.id } });
  });

  it("moslashuv: like artistni keyingi to'plamda ko'taradi", async () => {
    const b1 = await start(bob);
    const before = b1.tracks.filter((t) => artistOf(t.id) === 'D').length;
    const b2probe = await next(bob, b1.sessionId);
    // Like qilinadigan trek: eng kam mashhur artistdan (D, bo'lmasa C, bo'lmasa B) — jitter sababli
    // birinchi ikki to'plamda D/C chiqmasligi mumkin.
    const seen = [...b1.tracks, ...b2probe.tracks];
    const target = (['D', 'C', 'B'] as const)
      .map((k) => seen.find((t) => artistOf(t.id) === k))
      .find((t) => t !== undefined)!;
    expect(target).toBeDefined();
    const key = artistOf(target.id);
    await feedback(bob, b1.sessionId, target.id, 'like');
    await feedback(bob, b1.sessionId, target.id, 'complete', 200_000);
    const b3 = await next(bob, b1.sessionId);
    // Sessiyada allaqachon ko'rilgan treklar takrorlanmaydi — artistning qolgan treklari sonidan ko'p kutib bo'lmaydi.
    const seenIds = new Set([...b1.tracks, ...b2probe.tracks].map((t) => t.id));
    const remaining = artists[key].tracks.filter((id) => !seenIds.has(id)).length;
    expect(b3.tracks.filter((t) => artistOf(t.id) === key).length).toBeGreaterThanOrEqual(
      Math.min(Math.max(2, before), remaining),
    );
    expect(remaining === 0 || b3.tracks.some((t) => artistOf(t.id) === key)).toBe(true);
  });

  it('filtrlar: til (ru), faoliyat (sport — energiya/teg), explicit yashirish', async () => {
    const ru = await start(alice, { languages: ['ru'] });
    expect(ru.tracks.length).toBeGreaterThan(0);
    expect(ru.tracks.every((t) => artistOf(t.id) === 'A')).toBe(true);
    expect(ru.relaxed).toEqual([]);
    const workout = await start(alice, { activity: 'workout' });
    expect(workout.tracks.every((t) => ['A', 'B'].includes(artistOf(t.id)))).toBe(true);
    const calm = await start(alice, { moods: ['calm'] });
    expect({ relaxed: calm.relaxed, artists: calm.tracks.map((t) => artistOf(t.id)) }).toEqual({
      relaxed: [],
      artists: expect.not.arrayContaining(['A', 'B']),
    });
    const k1 = await start(kid, { activity: 'workout' });
    const k2 = await next(kid, k1.sessionId);
    expect([...k1.tracks, ...k2.tracks].map((t) => t.id)).not.toContain(explicitTrack);
  });

  it("mos trek yo'q — filtrlar yumshatiladi (relaxed), oqim bo'sh qolmaydi", async () => {
    const b = await start(alice, { languages: ['instrumental'], moods: ['calm'] });
    expect(b.relaxed).toContain('language');
    expect(b.tracks.length).toBeGreaterThan(0);
  });

  it("IDOR: boshqa foydalanuvchi sessiyasi — 404; sessiyada yo'q trek — 404", async () => {
    const b = await start(alice);
    expect(
      (await http({ method: 'GET', url: `/oqim/${b.sessionId}/next`, headers: bearer(bob.token) }))
        .statusCode,
    ).toBe(404);
    const f = await feedback(bob, b.sessionId, b.tracks[0].id, 'like');
    expect([f.statusCode, f.json().code]).toEqual([404, 'OQIM_NOT_FOUND']);
    const notIn = await feedback(alice, b.sessionId, randomUUID(), 'like');
    expect([notIn.statusCode, notIn.json().code]).toEqual([404, 'OQIM_TRACK_NOT_IN_SESSION']);
    expect(
      (await http({ method: 'GET', url: `/oqim/not-a-session/next`, headers: bearer(alice.token) }))
        .statusCode,
    ).toBe(404);
    expect((await feedback(alice, b.sessionId, b.tracks[0].id, 'love')).statusCode).toBe(400);
  });

  describe('kirish rejimlari (oqim_access)', () => {
    const ent = async (u: U) =>
      playerEntitlementsSchema.parse(
        (
          await http({ method: 'GET', url: '/player/entitlements', headers: bearer(u.token) })
        ).json(),
      );

    it('premium (standart): bepul — 403 PREMIUM_REQUIRED, Premium — ruxsat', async () => {
      const r = await http({
        method: 'POST',
        url: '/oqim/start',
        headers: bearer(free.token),
        payload: {},
      });
      expect([r.statusCode, r.json().code]).toEqual([403, 'PREMIUM_REQUIRED']);
      expect(await ent(free)).toMatchObject({ oqimCanPlay: false, oqimCanTune: false });
      expect(await ent(alice)).toMatchObject({ oqimCanPlay: true, oqimCanTune: true });
    });

    it('tuning_premium: bepul standart oqimni tinglaydi, sozlash/dislike/kamroq — 403', async () => {
      await settings.set('oqim_access', 'tuning_premium');
      expect(await ent(free)).toMatchObject({ oqimCanPlay: true, oqimCanTune: false });
      const b = await start(free);
      expect(b.tracks.length).toBeGreaterThan(0);
      expect((await next(free, b.sessionId)).tracks.length).toBeGreaterThan(0);
      expect((await feedback(free, b.sessionId, b.tracks[0].id, 'skip', 1000)).statusCode).toBe(
        200,
      );
      for (const kind of ['dislike', 'less_like_this']) {
        const r = await feedback(free, b.sessionId, b.tracks[1].id, kind);
        expect([r.statusCode, r.json().code]).toEqual([403, 'PREMIUM_REQUIRED']);
      }
      const tuned = await http({
        method: 'POST',
        url: '/oqim/start',
        headers: bearer(free.token),
        payload: { settings: { moods: ['sad'] } },
      });
      expect([tuned.statusCode, tuned.json().code]).toEqual([403, 'PREMIUM_REQUIRED']);
      expect(
        (
          await http({
            method: 'PUT',
            url: '/oqim/preferences',
            headers: bearer(free.token),
            payload: { moods: ['sad'] },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await http({
            method: 'PUT',
            url: `/me/dislikes/${artists.C.tracks[0]}`,
            headers: bearer(free.token),
          })
        ).statusCode,
      ).toBe(403);
    });

    it('all: hamma sozlay oladi', async () => {
      await settings.set('oqim_access', 'all');
      expect(await ent(free)).toMatchObject({ oqimCanPlay: true, oqimCanTune: true });
      expect((await start(free, { moods: ['calm'] })).tracks.length).toBeGreaterThan(0);
    });

    it('all_free_mode premium rejimidan ustun', async () => {
      await settings.set('all_free_mode', true);
      expect(await ent(free)).toMatchObject({ oqimCanPlay: true, oqimCanTune: true });
      expect((await start(free, { activity: 'relax' })).tracks.length).toBeGreaterThan(0);
    });
  });

  it('admin: trek teglari (kayfiyat + faoliyat) va xususiyatlar; oddiy foydalanuvchi — 403', async () => {
    const t = artists.C.tracks[0];
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/oqim/tracks/${t}/tags`,
          headers: bearer(alice.token),
        })
      ).statusCode,
    ).toBe(403);
    const mood = await prisma.mood.findFirstOrThrow({ where: { slug: 'sport' } });
    const r = await http({
      method: 'PUT',
      url: `/admin/oqim/tracks/${t}/tags`,
      headers: bearer(admin.token),
      payload: { moodIds: [mood.id], activities: ['focus', 'sleep'] },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      moodIds: [mood.id],
      activities: expect.arrayContaining(['focus', 'sleep']),
      features: { energy: expect.any(Number) },
    });
    expect(
      (await prisma.trackActivity.findMany({ where: { trackId: t } })).every(
        (a) => a.source === 'editorial',
      ),
    ).toBe(true);
    expect(
      (
        await http({
          method: 'PUT',
          url: `/admin/oqim/tracks/${t}/tags`,
          headers: bearer(admin.token),
          payload: { moodIds: [], activities: ['dance'] },
        })
      ).statusCode,
    ).toBe(400);
    const bf = await http({
      method: 'POST',
      url: '/admin/oqim/audio-features/backfill',
      headers: bearer(admin.token),
      payload: { limit: 10 },
    });
    expect([bf.statusCode, bf.json().enqueued]).toEqual([200, true]);
  });

  it("shu trekdan to'lqin: seedTrackId — urug' artist va o'xshash treklar oldinda, urug'ning o'zi yo'q", async () => {
    const seed = artists.D.tracks[2];
    const r = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(bob.token),
      payload: { settings: {}, seedTrackId: seed },
    });
    expect(r.statusCode).toBe(200);
    const b = oqimBatchSchema.parse(r.json());
    expect(b.seedTrackId).toBe(seed);
    expect(b.seed).toMatchObject({ type: 'track', id: seed });
    expect(b.tracks).toHaveLength(5);
    const ids = b.tracks.map((t) => t.id);
    expect(ids).not.toContain(seed);
    // Eng kam mashhur artist (D) + tempo/energiyasi yaqin C — mashhur A/B emas.
    expect(new Set(ids.map(artistOf))).toEqual(new Set(['C', 'D']));
    expect(ids.filter((id) => artistOf(id) === 'D').length).toBeGreaterThanOrEqual(2);
    // Urug' — joriy trek: unga passiv signal qabul qilinadi.
    expect((await feedback(bob, b.sessionId, seed, 'complete')).statusCode).toBe(200);
    // Oddiy start — urug' yo'q.
    expect((await start(bob)).seedTrackId).toBeNull();
    // Ko'rinmaydigan urug': 18+ filtri yoqilgan foydalanuvchi uchun explicit trek, noma'lum trek — 404; noto'g'ri ID — 400.
    const hidden = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(kid.token),
      payload: { seedTrackId: explicitTrack },
    });
    expect([hidden.statusCode, hidden.json().code]).toEqual([404, 'TRACK_NOT_FOUND']);
    const missing = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(bob.token),
      payload: { seedTrackId: randomUUID() },
    });
    expect([missing.statusCode, missing.json().code]).toEqual([404, 'TRACK_NOT_FOUND']);
    expect(
      (
        await http({
          method: 'POST',
          url: '/oqim/start',
          headers: bearer(bob.token),
          payload: { seedTrackId: 'x' },
        })
      ).statusCode,
    ).toBe(400);
    // Premium kerak (oqim_access=premium): bepul — 403, urug' bilan ham.
    const denied = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(free.token),
      payload: { seedTrackId: seed },
    });
    expect([denied.statusCode, denied.json().code]).toEqual([403, 'PREMIUM_REQUIRED']);
  });

  it("artistdan to'lqin: seedArtistId — artist treklari oldinda, seed javobda; ko'rinmas artist — 404; ikki urug' — 400", async () => {
    const r = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(bob.token),
      payload: { settings: {}, seedArtistId: artists.D.id },
    });
    expect(r.statusCode).toBe(200);
    const b = oqimBatchSchema.parse(r.json());
    expect(b.seed).toEqual({ type: 'artist', id: artists.D.id, title: 'Artist D' });
    expect(b.seedTrackId).toBeNull();
    expect(b.tracks).toHaveLength(5);
    const ids = b.tracks.map((t) => t.id);
    // Eng kam mashhur D baribir ko'pchilik (urug' og'irligi + "top artistlar" boshida).
    expect(ids.filter((id) => artistOf(id) === 'D').length).toBeGreaterThanOrEqual(3);
    expect(artistOf(ids[0])).toBe('D');
    // Keyingi to'plam ham shu sessiyada (urug' saqlanadi).
    expect((await next(bob, b.sessionId)).seed?.type).toBe('artist');
    const gone = await prisma.artist.create({
      data: { slug: `gone-${Date.now()}`, name: 'Gone', deletedAt: new Date() },
    });
    const hidden = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(bob.token),
      payload: { seedArtistId: gone.id },
    });
    expect([hidden.statusCode, hidden.json().code]).toEqual([404, 'ARTIST_NOT_FOUND']);
    const two = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(bob.token),
      payload: { seedArtistId: artists.D.id, seedTrackId: artists.D.tracks[0] },
    });
    expect(two.statusCode).toBe(400);
    const denied = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(free.token),
      payload: { seedArtistId: artists.D.id },
    });
    expect([denied.statusCode, denied.json().code]).toEqual([403, 'PREMIUM_REQUIRED']);
  });

  it("albomdan to'lqin: seedAlbumId — albom ijrochilari oldinda; yashirin/noma'lum albom — 404", async () => {
    const past = new Date(Date.now() - 5 * 86_400_000);
    const album = await prisma.album.create({
      data: {
        title: 'D albomi',
        slug: `d-album-${Date.now()}`,
        type: 'album',
        status: 'published',
        publishedAt: past,
        rightsHolderType: 'artist',
        ownerArtistId: artists.D.id,
        releaseTracks: {
          create: artists.D.tracks.slice(0, 3).map((trackId, i) => ({ trackId, position: i + 1 })),
        },
      },
    });
    const r = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(bob.token),
      payload: { settings: {}, seedAlbumId: album.id },
    });
    expect(r.statusCode).toBe(200);
    const b = oqimBatchSchema.parse(r.json());
    expect(b.seed).toEqual({ type: 'album', id: album.id, title: 'D albomi' });
    expect(b.tracks.length).toBeGreaterThan(0);
    const ids = b.tracks.map((t) => t.id);
    expect(ids.filter((id) => artistOf(id) === 'D').length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids.map(artistOf)).has('A')).toBe(false);
    const draft = await prisma.album.create({
      data: {
        title: 'Qoralama',
        slug: `draft-${Date.now()}`,
        type: 'album',
        status: 'draft',
        rightsHolderType: 'artist',
        ownerArtistId: artists.D.id,
      },
    });
    for (const id of [draft.id, randomUUID()]) {
      const x = await http({
        method: 'POST',
        url: '/oqim/start',
        headers: bearer(bob.token),
        payload: { seedAlbumId: id },
      });
      expect([x.statusCode, x.json().code]).toEqual([404, 'ALBUM_NOT_FOUND']);
    }
    // Bepul dvigatel (radio) ham albom urug'ini qabul qiladi — o'sha nom bilan.
    const radio = await http({
      method: 'POST',
      url: '/radio',
      headers: bearer(free.token),
      payload: { seedType: 'album', seedId: album.id, limit: 5 },
    });
    expect(radio.statusCode).toBe(200);
    const rb = radioBatchSchema.parse(radio.json());
    expect(rb.seed).toEqual({ type: 'album', id: album.id, title: 'D albomi' });
    expect(rb.tracks.length).toBeGreaterThan(0);
    const draftRadio = await http({
      method: 'POST',
      url: '/radio',
      headers: bearer(free.token),
      payload: { seedType: 'album', seedId: draft.id },
    });
    expect([draftRadio.statusCode, draftRadio.json().code]).toEqual([404, 'ALBUM_NOT_FOUND']);
  });

  it("to'lqin marshruti: premium rejimida bepul — radio (source=radio); tuning_premium — oqim standart sozlama bilan, sozlash 403", async () => {
    // premium: bepul foydalanuvchiga oqim yopiq, bepul radio dvigateli o'sha urug' bilan ishlaydi.
    expect(
      (
        await http({
          method: 'POST',
          url: '/oqim/start',
          headers: bearer(free.token),
          payload: { seedTrackId: artists.C.tracks[0] },
        })
      ).statusCode,
    ).toBe(403);
    const radio = await http({
      method: 'POST',
      url: '/radio',
      headers: bearer(free.token),
      payload: { seedType: 'track', seedId: artists.C.tracks[0], limit: 5 },
    });
    expect(radio.statusCode).toBe(200);
    const rb = radioBatchSchema.parse(radio.json());
    const r = await http({
      method: 'POST',
      url: '/plays',
      headers: bearer(free.token),
      payload: {
        events: [
          {
            clientEventId: randomUUID(),
            trackId: rb.tracks[0].id,
            occurredAt: new Date(Date.now() - 60_000).toISOString(),
            durationListenedMs: 60_000,
            source: 'radio',
            skipped: false,
            isOffline: false,
          },
        ],
      },
    });
    expect(r.statusCode).toBe(201);
    expect(
      (
        await prisma.playEvent.findFirstOrThrow({
          where: { userId: free.id, trackId: rb.tracks[0].id },
        })
      ).source,
    ).toBe('radio');
    // tuning_premium: bepul — urug'li oqim standart sozlama bilan; sozlama bilan — 403.
    await settings.set('oqim_access', 'tuning_premium');
    const ok = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(free.token),
      payload: { settings: {}, seedArtistId: artists.C.id },
    });
    expect([ok.statusCode, oqimBatchSchema.parse(ok.json()).seed?.type]).toEqual([200, 'artist']);
    const tuned = await http({
      method: 'POST',
      url: '/oqim/start',
      headers: bearer(free.token),
      payload: { settings: { moods: ['calm'] }, seedArtistId: artists.C.id },
    });
    expect([tuned.statusCode, tuned.json().code]).toEqual([403, 'PREMIUM_REQUIRED']);
  });

  it("kichik katalog (3 ta trek): to'lqin ham, radio ham to'xtamaydi, qo'shiqlar aylanaveradi", async () => {
    const keep = artists.C.tracks.slice(0, 3);
    const hidden = await prisma.track.findMany({
      where: { id: { notIn: keep } },
      select: { id: true },
    });
    const where = { id: { in: hidden.map((t) => t.id) } };
    await prisma.track.updateMany({ where, data: { status: 'draft' } });
    try {
      const b = await start(alice);
      expect(b.tracks.length).toBeGreaterThan(0);
      const heard = b.tracks.map((t) => t.id);
      for (let i = 0; i < 12; i++) {
        const n = await next(alice, b.sessionId);
        expect(n.tracks.length).toBeGreaterThan(0);
        heard.push(...n.tracks.map((t) => t.id));
      }
      expect(new Set(heard)).toEqual(new Set(keep));

      const r = await http({
        method: 'POST',
        url: '/radio',
        headers: bearer(free.token),
        payload: { seedType: 'track', seedId: keep[0], limit: 5 },
      });
      const rb = radioBatchSchema.parse(r.json());
      for (let i = 0; i < 6; i++) {
        const n = radioBatchSchema.parse(
          (
            await http({
              method: 'GET',
              url: `/radio/${rb.sessionId}/next?limit=5`,
              headers: bearer(free.token),
            })
          ).json(),
        );
        expect(n.tracks.length).toBeGreaterThan(0);
      }
    } finally {
      await prisma.track.updateMany({ where, data: { status: 'published' } });
    }
  });

  it('tinglash hodisasi source=oqim qabul qilinadi', async () => {
    const b: OqimBatch = await start(alice);
    const r = await http({
      method: 'POST',
      url: '/plays',
      headers: bearer(alice.token),
      payload: {
        events: [
          {
            clientEventId: randomUUID(),
            trackId: b.tracks[0].id,
            occurredAt: new Date(Date.now() - 60_000).toISOString(),
            durationListenedMs: 60_000,
            source: 'oqim',
            skipped: false,
            isOffline: false,
          },
        ],
      },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ accepted: 1 });
    expect(
      (
        await prisma.playEvent.findFirstOrThrow({
          where: { userId: alice.id, trackId: b.tracks[0].id },
        })
      ).source,
    ).toBe('oqim');
  });
});
