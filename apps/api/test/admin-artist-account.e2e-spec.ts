/** Admin: artistni tahrirlash, telefon+kod bilan akkauntga biriktirish va qo'shiqqa ishtirokchi artistlar. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

describe('Admin artist sahifasi', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let admin: Staff;
  let other: Staff;
  let cat: Staff;
  let seq = 0;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    admin = await fx.staff('+998903000401', 'partners.manage', 'catalog.read', 'catalog.write');
    other = await fx.staff('+998903000402', 'partners.manage');
    cat = await fx.staff('+998903000403', 'catalog.read', 'catalog.write');
    await flushRedis();
  });
  after(async () => {
    await app.close();
  });

  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, at: string, payload?: object) =>
    http({ method, url: `/admin${url}`, headers: bearer(at), ...(payload ? { payload } : {}) });
  const artist = (name: string, over: object = {}) =>
    fx.prisma.artist.create({
      data: { name, slug: `acc-${++seq}`, status: 'active', isClaimable: true, ...over },
    });
  const code = (id: string, phone: string, at = admin.at) =>
    call('POST', `/partners/artists/${id}/account/code`, at, { phone });
  const link = (id: string, phone: string, otp: string, at = admin.at) =>
    call('POST', `/partners/artists/${id}/account`, at, { phone, code: otp });

  it("yangi raqam: kod bilan akkaunt ochiladi, sahifa uniki bo'ladi va o'sha raqam bilan kiradi", async () => {
    const phone = '+998905550101';
    const a = await artist('Biriktir');
    const sent = await code(a.id, phone);
    expect(sent.statusCode).toBe(200);
    // Javobda kod ham, raqam ro'yxatdan o'tgani ham aytilmaydi
    expect(Object.keys(sent.json()).sort()).toEqual(['expiresInSec', 'retryAfterSec']);
    const otp = lastOtp(app, phone);
    const wrong = await link(a.id, phone, otp === '111111' ? '222222' : '111111');
    expect([wrong.statusCode, wrong.json().code]).toEqual([400, 'OTP_INVALID']);
    expect(await fx.prisma.user.count({ where: { phone } })).toBe(0);
    // Kod faqat uni so'ragan xodimda ishlaydi va kirish kodi sifatida yaramaydi
    expect((await link(a.id, phone, otp, other.at)).json().code).toBe('OTP_EXPIRED');
    const login = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: otp },
    });
    expect(login.statusCode).toBe(400);

    const ok = await link(a.id, phone, otp);
    expect(ok.statusCode).toBe(200);
    const res = ok.json();
    expect(res).toMatchObject({ created: true, account: { name: 'Biriktir' } });
    expect(res.account.phone).not.toContain('5550101');
    expect((await link(a.id, phone, otp)).json().code).toBe('ARTIST_HAS_OWNER');
    expect((await code(a.id, '+998905550102')).json().code).toBe('ARTIST_HAS_OWNER');
    expect(await fx.prisma.artist.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      isClaimable: false,
      verifiedAt: expect.any(Date),
    });

    const me = await fx.phoneLogin(phone);
    expect(me.user.id).toBe(res.account.userId);
    expect(me.user.roles).toContain('artist');
    expect(
      await fx.prisma.auditLog.count({
        where: { action: 'partner.artist.account.link', entityId: a.id },
      }),
    ).toBe(1);
    await flushRedis();
  });

  it("bor akkauntga biriktiriladi, kutayotgan da'volar yopiladi, AI sahifa tasdiqlangan bo'lmaydi", async () => {
    const phone = '+998905550103';
    const user = (await fx.phoneLogin(phone)).user.id as string;
    const rival = (await fx.phoneLogin('+998905550104')).user.id as string;
    await flushRedis();
    const a = await artist('AI Navo', { isAi: true });
    await fx.prisma.artistProfileClaim.createMany({
      data: [user, rival].map((userId) => ({ artistId: a.id, userId })),
    });
    await code(a.id, phone);
    const r = await link(a.id, phone, lastOtp(app, phone));
    expect(r.json()).toMatchObject({ created: false, account: { userId: user } });
    expect(
      (await fx.prisma.artist.findUniqueOrThrow({ where: { id: a.id } })).verifiedAt,
    ).toBeNull();
    const claims = await fx.prisma.artistProfileClaim.findMany({ where: { artistId: a.id } });
    expect(Object.fromEntries(claims.map((c) => [c.userId, c.status]))).toEqual({
      [user]: 'approved',
      [rival]: 'rejected',
    });
  });

  it('ruxsat, 2FA tasdig‘i va bloklangan akkaunt', async () => {
    const a = await artist('Himoya');
    expect((await code(a.id, '+998905550105', cat.at)).statusCode).toBe(403);
    expect((await code(a.id, '12345')).statusCode).toBe(400);
    const phone = '+998905550106';
    const user = (await fx.phoneLogin(phone)).user.id as string;
    await flushRedis();
    await fx.prisma.user.update({ where: { id: user }, data: { status: 'blocked' } });
    await code(a.id, phone);
    expect((await link(a.id, phone, lastOtp(app, phone))).statusCode).toBeGreaterThanOrEqual(400);
    expect(await fx.prisma.artistMember.count({ where: { artistId: a.id } })).toBe(0);
    await fx.expireStepUp(other.userId);
    const old = await code(a.id, '+998905550107', other.at);
    expect([old.statusCode, old.json().code]).toEqual([403, 'STEP_UP_REQUIRED']);
  });

  it('profil: nom, bio, shahar, havolalar va tayyor rasm saqlanadi', async () => {
    const a = await artist('Eski nom');
    const image = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'image_original',
        usage: 'avatar',
        bucket: 'b',
        storageKey: `k/${a.id}`,
        status: 'processing',
        uploadedById: cat.userId,
      } as never,
    });
    const body = {
      name: 'Yangi nom',
      bio: 'Bio',
      city: 'Buxoro',
      socials: { telegram: 'https://t.me/x' },
      avatarUploadId: image.id,
    };
    const url = `/catalog/artists/${a.id}`;
    const wait = await call('PATCH', url, cat.at, body);
    expect([wait.statusCode, wait.json().code]).toEqual([409, 'COVER_NOT_READY']);
    expect((await call('GET', url, cat.at)).json().name).toBe('Eski nom');
    await fx.prisma.mediaAsset.update({ where: { id: image.id }, data: { status: 'ready' } });
    expect((await call('PATCH', url, cat.at, body)).statusCode).toBe(200);
    const d = (await call('GET', url, cat.at)).json();
    expect(d).toMatchObject({
      name: 'Yangi nom',
      bio: 'Bio',
      city: 'Buxoro',
      socials: { telegram: 'https://t.me/x' },
      account: null,
    });
    expect(d.avatarUrl).toBeTruthy();
    // eslint-disable-next-line no-script-url
    const bad = await call('PATCH', url, cat.at, { socials: { website: 'javascript:alert(1)' } });
    expect(bad.statusCode).toBe(400);
  });

  it("ishtirokchi artistlar: qo'shiladi, tartibi saqlanadi, asosiy artist qabul qilinmaydi", async () => {
    const [main, f1, f2] = await Promise.all([artist('Asosiy'), artist('Ali'), artist('Vali')]);
    const track = await fx.prisma.track.create({
      data: {
        title: 'Duet',
        slug: `duet-${Date.now()}`,
        status: 'published',
        durationMs: 180_000,
        rightsHolderType: 'artist',
        ownerArtistId: main.id,
        artists: { create: { artistId: main.id, role: 'primary' } },
      } as never,
    });
    const album = await fx.prisma.album.create({
      data: {
        title: 'Duet',
        slug: `duet-${Date.now()}`,
        type: 'single',
        status: 'published',
        rightsHolderType: 'artist',
        ownerArtistId: main.id,
        artists: { create: { artistId: main.id, role: 'primary' } },
        releaseTracks: { create: { trackId: track.id, position: 1 } },
      } as never,
    });
    const set = (ids: string[]) =>
      call('PATCH', `/catalog/releases/${album.id}`, cat.at, {
        tracks: [{ id: track.id, featuredArtistIds: ids }],
      });
    const r = await set([f2.id, f1.id]);
    expect(r.statusCode).toBe(200);
    expect(r.json().tracks[0].featuredArtists).toEqual([
      { id: f2.id, name: 'Vali' },
      { id: f1.id, name: 'Ali' },
    ]);
    const pub = await http({ method: 'GET', url: `/tracks/${track.id}` });
    expect(pub.json().artists.map((x: { name: string }) => x.name)).toEqual([
      'Asosiy',
      'Vali',
      'Ali',
    ]);
    expect((await set([main.id])).json().code).toBe('FEATURED_IS_PRIMARY');
    expect((await set([])).json().tracks[0].featuredArtists).toEqual([]);
    const log = await fx.prisma.entityChange.findFirstOrThrow({
      where: { entityId: track.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(log.diff).toEqual({ featuredArtists: { from: null, to: 'Vali, Ali' } });
  });
});
