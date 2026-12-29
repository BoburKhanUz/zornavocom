/** Studiya: qo'shiqqa ishtirokchi (feat.) artistlar — qoralama, cheklovlar, moderatsiyada ko'rinishi va reviziya. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { fakeStorage, upload, type FakeStorage } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Studiya: ishtirokchi artistlar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let storage: FakeStorage;
  let mod: Staff;
  let owner: { id: string; at: string };
  let star: { id: string; at: string };
  let genreId: string;
  let releaseId: string;
  let trackId: string;
  const a: Record<string, string> = {};
  let seq = 0;

  const artist = async (name: string, over: object = {}) =>
    (
      await fx.prisma.artist.create({
        data: { name, slug: `ft-${++seq}`, status: 'active', ...over },
      })
    ).id;
  const login = async (phone: string) => {
    const s = await fx.phoneLogin(phone);
    return { id: s.user.id as string, at: s.tokens.accessToken as string };
  };
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, at: string, p?: object) =>
    http({ method, url, headers: bearer(at), ...(p ? { payload: p } : {}) });
  const setFeatured = (ids: string[], at = owner.at) =>
    call('PATCH', `/studio/releases/${releaseId}`, at, {
      tracks: [{ id: trackId, title: 'Duet', featuredArtistIds: ids }],
    });
  const featuredIds = async () =>
    (
      await fx.prisma.trackArtist.findMany({
        where: { trackId, role: 'featured' },
        orderBy: { position: 'asc' },
      })
    ).map((x) => x.artistId);
  const queue = async (id: string) =>
    (await call('GET', `/admin/moderation/items/${id}`, mod.at)).json();
  const decide = async (id: string, decision: 'approve' | 'reject') =>
    (
      await call('POST', '/admin/moderation/decisions', mod.at, {
        itemIds: [id],
        decision,
        ...(decision === 'reject' ? { note: 'sabab' } : {}),
      })
    ).json().results[0];

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    storage = fakeStorage(app);
    await resetDb(fx.prisma);
    mod = await fx.staff('+998903000501', 'moderation.review');
    await fx.stepUp(mod);
    owner = await login('+998903000502');
    star = await login('+998903000503');
    await flushRedis();
    a.main = await artist('Asosiy', { autoApprove: true });
    a.own = await artist('Ikkinchi loyiham');
    a.star = await artist('Mashhur', { verifiedAt: new Date() });
    a.third = await artist('Uchinchi');
    a.hidden = await artist('Yashirin', { status: 'pending' });
    await fx.prisma.artistMember.createMany({
      data: [
        { artistId: a.main, userId: owner.id, role: 'owner' },
        { artistId: a.own, userId: owner.id, role: 'owner' },
        { artistId: a.star, userId: star.id, role: 'owner' },
      ],
    });
    genreId = (
      await fx.prisma.genre.create({ data: { slug: 'ft', nameI18n: { 'uz-Latn': 'Estrada' } } })
    ).id;
  });
  after(async () => {
    await app.close();
  });

  it('qidiruv faqat ommaviy maʼlumotni beradi', async () => {
    const r = await http({ method: 'GET', url: '/search?q=Mashhur&type=artist&limit=8' });
    expect(r.statusCode).toBe(200);
    const [hit] = r.json().artists;
    expect(hit).toMatchObject({ id: a.star, name: 'Mashhur', verified: true });
    for (const k of ['phone', 'userId', 'account', 'members', 'email'])
      expect(hit).not.toHaveProperty(k);
    const hidden = await http({ method: 'GET', url: '/search?q=Yashirin&type=artist' });
    expect(hidden.json().artists).toEqual([]);
  });

  it('qoralama: qoʻshiladi, tartibi saqlanadi, avto-saqlash oʻchirib yubormaydi', async () => {
    const rel = await call('POST', '/studio/releases', owner.at, {
      type: 'single',
      title: 'Duet',
      primaryArtistId: a.main,
      publisherLabelId: null,
    });
    releaseId = rel.json().id;
    const cover = await upload(app, http, storage, owner.at, 'cover');
    const audio = await upload(app, http, storage, owner.at, 'audio');
    const up = await call('PATCH', `/studio/releases/${releaseId}`, owner.at, {
      genreId,
      language: 'uz',
      coverUploadId: cover,
      tracks: [
        {
          title: 'Duet',
          audioUploadId: audio,
          explicit: false,
          language: 'uz',
          durationSec: 180,
          credits: [{ role: 'performer', name: 'Asosiy' }],
          featuredArtistIds: [a.star, a.third],
        },
      ],
    });
    expect(up.statusCode).toBe(200);
    trackId = up.json().tracks[0].id;
    expect(up.json().tracks[0].featuredArtists).toEqual([
      { id: a.star, name: 'Mashhur' },
      { id: a.third, name: 'Uchinchi' },
    ]);
    expect((await setFeatured([a.third, a.star])).statusCode).toBe(200);
    expect(await featuredIds()).toEqual([a.third, a.star]);
    // Maydonsiz avto-saqlash (eski mijoz) ro'yxatga tegmaydi
    await call('PATCH', `/studio/releases/${releaseId}`, owner.at, {
      tracks: [{ id: trackId, title: 'Duet' }],
    });
    expect(await featuredIds()).toEqual([a.third, a.star]);
  });

  it('asosiy, yashirin, yoʻq artist va 10 tadan koʻpi qabul qilinmaydi', async () => {
    expect((await setFeatured([a.main])).json().code).toBe('FEATURED_IS_PRIMARY');
    expect((await setFeatured([a.hidden])).json().code).toBe('FEATURED_NOT_AVAILABLE');
    expect((await setFeatured([crypto.randomUUID()])).json().code).toBe('FEATURED_NOT_AVAILABLE');
    expect(
      (await setFeatured(Array.from({ length: 11 }, () => crypto.randomUUID()))).statusCode,
    ).toBe(400);
    expect((await setFeatured([a.third], star.at)).statusCode).toBe(404);
    expect(await featuredIds()).toEqual([a.third, a.star]);
    // Tanlangandan keyin yashirilgan artist qoralamani saqlashga to'sqinlik qilmaydi
    await fx.prisma.artist.update({ where: { id: a.third }, data: { status: 'suspended' } });
    expect((await setFeatured([a.star, a.third])).statusCode).toBe(200);
    await fx.prisma.artist.update({ where: { id: a.third }, data: { status: 'active' } });
  });

  it('ishtirokchiga huquq ham, daromad ulushi ham berilmaydi', async () => {
    const splits = () => fx.prisma.trackRightsSplit.findMany({ where: { trackId } });
    const before = await splits();
    await setFeatured([a.star]);
    await setFeatured([a.star, a.own]);
    expect(await splits()).toEqual(before);
    expect(before.some((s) => s.artistId === a.star)).toBe(false);
    expect((await call('GET', `/studio/releases/${releaseId}`, star.at)).statusCode).toBe(404);
    const list = await call('GET', `/studio/artist/releases?artistId=${a.star}`, star.at);
    expect(JSON.stringify(list.json())).not.toContain(releaseId);
  });

  it('moderator ishtirokchilarni koʻradi; begona nom avto-tasdiqqa mos emas', async () => {
    const sent = await call('POST', `/studio/releases/${releaseId}/submit`, owner.at, {
      rightsConfirmed: true,
    });
    expect(sent.statusCode).toBeLessThan(300);
    const item = await fx.prisma.moderationItem.findFirstOrThrow({
      where: { targetType: 'album', targetId: releaseId },
    });
    const v = await queue(item.id);
    expect(v.tracks[0].featuredArtists).toEqual([
      { id: a.star, name: 'Mashhur', verified: true, managed: false },
      { id: a.own, name: 'Ikkinchi loyiham', verified: false, managed: true },
    ]);
    expect(v.autoApproveEligible).toBe(false);
    // Yuborilgandan keyin to'g'ridan-to'g'ri o'zgarmaydi
    expect((await setFeatured([])).statusCode).toBe(409);
    await fx.prisma.album.update({
      where: { id: releaseId },
      data: { status: 'published', publishedAt: new Date() },
    });
    await fx.prisma.track.update({
      where: { id: trackId },
      data: { status: 'published', publishedAt: new Date(), durationMs: 180_000 },
    });
    await fx.prisma.moderationItem.update({
      where: { id: item.id },
      data: { status: 'approved', resolvedAt: new Date() },
    });
  });

  it('eʼlon qilingan qoʻshiq: reviziya faqat tasdiqdan keyin qoʻllanadi va tinglovchiga koʻrinadi', async () => {
    const send = (ids: string[]) =>
      call('POST', `/studio/tracks/${trackId}/revisions`, owner.at, { featuredArtistIds: ids });
    expect((await send([a.main])).json().code).toBe('FEATURED_IS_PRIMARY');
    expect((await send([a.hidden])).json().code).toBe('FEATURED_NOT_AVAILABLE');
    const no = await send([a.third]);
    expect(no.statusCode).toBe(201);
    expect(await decide(no.json().moderationItemId, 'reject')).toMatchObject({ ok: true });
    expect(await featuredIds()).toEqual([a.star, a.own]);

    const rev = await send([a.third, a.star]);
    expect(await featuredIds()).toEqual([a.star, a.own]);
    const v = await queue(rev.json().moderationItemId);
    expect(v.diff).toEqual([
      {
        field: 'featuredArtists',
        before: 'Mashhur, Ikkinchi loyiham',
        after: 'Uchinchi, Mashhur',
      },
    ]);
    expect(v.tracks[0].featuredArtists.map((x: { name: string }) => x.name)).toEqual([
      'Uchinchi',
      'Mashhur',
    ]);
    const splits = await fx.prisma.trackRightsSplit.findMany({ where: { trackId } });
    expect(await decide(rev.json().moderationItemId, 'approve')).toMatchObject({
      ok: true,
      status: 'applied',
    });
    expect(await featuredIds()).toEqual([a.third, a.star]);
    expect(await fx.prisma.trackRightsSplit.findMany({ where: { trackId } })).toEqual(splits);
    const pub = await http({ method: 'GET', url: `/tracks/${trackId}` });
    expect(pub.json().artists.map((x: { name: string }) => x.name)).toEqual([
      'Asosiy',
      'Uchinchi',
      'Mashhur',
    ]);
    const log = await fx.prisma.entityChange.findFirstOrThrow({
      where: { entityId: trackId, source: 'moderation' },
    });
    expect(log.diff).toEqual({
      featuredArtists: { from: 'Mashhur, Ikkinchi loyiham', to: 'Uchinchi, Mashhur' },
    });
  });
});
