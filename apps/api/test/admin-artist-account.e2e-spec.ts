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

  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    at: string,
    payload?: object,
  ) => http({ method, url: `/admin${url}`, headers: bearer(at), ...(payload ? { payload } : {}) });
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

  describe('hisobdan uzish', () => {
    const unlink = (id: string, userId: string, at = admin.at, reason = 'Sahifa sotildi') =>
      call('DELETE', `/partners/artists/${id}/account`, at, { userId, reason });
    /** Egasi bor sahifa: kabinetga kirish tokeni bilan. */
    const owned = async (name: string, phone: string, over: object = {}) => {
      const a = await artist(name, { isClaimable: false, ...over });
      const { user, tokens } = await fx.phoneLogin(phone);
      await fx.prisma.artistMember.create({
        data: { artistId: a.id, userId: user.id, role: 'owner' },
      });
      await fx.prisma.userRole.upsert({
        where: { userId_role: { userId: user.id, role: 'artist' } },
        create: { userId: user.id, role: 'artist' },
        update: {},
      });
      await flushRedis();
      return { a, userId: user.id as string, at: tokens.accessToken as string };
    };
    const studio = (url: string, at: string) =>
      http({ method: 'GET', url: `/studio${url}`, headers: bearer(at) });
    const card = (artistId: string, mask: string, userId: string) =>
      fx.prisma.payoutAccount.create({
        data: {
          holderType: 'artist',
          artistId,
          type: 'card',
          detailsEnc: 'x',
          displayMask: mask,
          holderName: 'Eski Ega',
          isDefault: true,
          status: 'verified',
          createdByUserId: userId,
        },
      });

    it("kirish darhol yopiladi, balans/tarix o'zgarmaydi, yangi ega eskisining ma'lumotini ko'rmaydi", async () => {
      const verifiedAt = new Date();
      const o = await owned('Uzildi', '+998905550120', { verifiedAt });
      const acc = await card(o.a.id, '8600 •••• 1111', o.userId);
      const reqRow = await fx.prisma.payoutRequest.create({
        data: {
          holderType: 'artist',
          artistId: o.a.id,
          payoutAccountId: acc.id,
          amountMinor: 5_000_000n,
          status: 'rejected',
          rejectionReason: 'Shaxsiy izoh',
          requestedByUserId: o.userId,
        },
      });
      await fx.prisma.ledgerEntry.create({
        data: { holderType: 'artist', artistId: o.a.id, type: 'royalty', amountMinor: 70_000_000n },
      });
      const template = await fx.prisma.contractTemplate.create({
        data: {
          code: `unlink_${Date.now()}`,
          audience: 'artist',
          titleI18n: { 'uz-Latn': 'Shartnoma' },
          isActive: true,
        } as never,
      });
      const version = await fx.prisma.contractVersion.create({
        data: { templateId: template.id, version: 1, status: 'published' } as never,
      });
      const sig = await fx.prisma.contractSignature.create({
        data: {
          versionId: version.id,
          signerUserId: o.userId,
          artistId: o.a.id,
          method: 'sms_otp',
          locale: 'uz-Latn',
          textSha256: 'a'.repeat(64),
          ip: '127.0.0.1',
          userAgent: 'test',
          signerPhone: '+998905550120',
          pdfStorageKey: 'contracts/x.pdf',
        } as never,
      });
      const q = `?mode=artist&artistId=${o.a.id}`;
      expect((await studio(`/payout/bank${q}`, o.at)).json().accountMasked).toBe('8600 •••• 1111');
      const signed = await studio(`/contracts/signatures${q}`, o.at);
      expect([signed.statusCode, signed.json().length]).toEqual([200, 1]);
      const ledger = () =>
        fx.prisma.ledgerEntry.findMany({ where: { artistId: o.a.id }, orderBy: { id: 'asc' } });
      const before = await ledger();

      const r = await unlink(o.a.id, o.userId);
      expect(r.statusCode).toBe(200);
      // O'sha (eski) token bilan ham kabinet darhol yopiq
      expect((await studio(`/payout/bank${q}`, o.at)).statusCode).toBe(404);
      expect((await studio(`/payout/balance${q}`, o.at)).statusCode).toBe(404);
      expect((await studio(`/contracts/signatures${q}`, o.at)).statusCode).toBe(404);
      expect(await fx.prisma.userRole.count({ where: { userId: o.userId, role: 'artist' } })).toBe(
        0,
      );
      expect(await ledger()).toEqual(before);
      expect(await fx.prisma.payoutRequest.findUniqueOrThrow({ where: { id: reqRow.id } })).toEqual(
        reqRow,
      );
      expect(await fx.prisma.artist.findUniqueOrThrow({ where: { id: o.a.id } })).toMatchObject({
        status: 'active',
        verifiedAt,
        isClaimable: false,
      });
      const log = await fx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'partner.artist.account.unlink', entityId: o.a.id },
      });
      expect(log.meta).toMatchObject({
        userId: o.userId,
        reason: 'Sahifa sotildi',
        payoutAccountsClosed: 1,
      });
      expect((await call('GET', `/catalog/artists/${o.a.id}`, admin.at)).json().account).toBeNull();
      expect((await unlink(o.a.id, o.userId)).json().code).toBe('ARTIST_NOT_LINKED');

      // Boshqa odamga biriktiriladi
      const phone = '+998905550121';
      await code(o.a.id, phone);
      expect((await link(o.a.id, phone, lastOtp(app, phone))).statusCode).toBe(200);
      const next = await fx.phoneLogin(phone);
      const at = next.tokens.accessToken as string;
      await flushRedis();
      const bank = await studio(`/payout/bank${q}`, at);
      expect(bank.statusCode).toBe(200);
      expect(
        await fx.prisma.payoutAccount.count({ where: { artistId: o.a.id, deletedAt: null } }),
      ).toBe(0);
      expect(bank.json()).toBeNull();
      expect((await studio(`/payout/balance${q}`, at)).json().availableUzs).toBe(700_000);
      const reqs = await studio(`/payout/requests${q}`, at);
      expect(reqs.json()).toMatchObject([
        { amountUzs: 50_000, accountMasked: '••••', rejectionReason: null, paymentReference: null },
      ]);
      expect((await studio(`/contracts/signatures${q}`, at)).json()).toEqual([]);
      expect((await studio(`/contracts/signatures/${sig.id}/pdf${q}`, at)).statusCode).toBe(404);
      const contracts = (await studio(`/contracts${q}`, at)).json() as { id: string }[];
      expect(contracts.find((c) => c.id === version.id)).toMatchObject({
        status: 'pending',
        signedAt: null,
      });
    });

    it("tugallanmagan to'lov bo'lsa rad etiladi va hech narsa o'zgarmaydi", async () => {
      const o = await owned("To'lovli", '+998905550122');
      const acc = await card(o.a.id, '8600 •••• 2222', o.userId);
      const base = { holderType: 'artist' as const, artistId: o.a.id, payoutAccountId: acc.id };
      const row = await fx.prisma.payoutRequest.create({
        data: { ...base, amountMinor: 5_000_000n, requestedByUserId: o.userId },
      });
      const refused = async () => {
        const r = await unlink(o.a.id, o.userId);
        expect([r.statusCode, r.json().code]).toEqual([409, 'ARTIST_PAYOUT_IN_PROGRESS']);
        await flushRedis();
      };
      for (const status of ['pending', 'approved', 'processing'] as const) {
        await fx.prisma.payoutRequest.update({ where: { id: row.id }, data: { status } });
        await refused();
      }
      await fx.prisma.payoutRequest.update({ where: { id: row.id }, data: { status: 'rejected' } });
      // So'rovsiz (paket eksportidagi) to'lov ham kutiladi
      const pay = await fx.prisma.payout.create({
        data: { ...base, amountMinor: 1_000_000n, netAmountMinor: 1_000_000n },
      });
      await refused();
      expect(await fx.prisma.artistMember.count({ where: { artistId: o.a.id } })).toBe(1);
      expect(
        (await fx.prisma.payoutAccount.findUniqueOrThrow({ where: { id: acc.id } })).deletedAt,
      ).toBeNull();
      await fx.prisma.payout.update({ where: { id: pay.id }, data: { status: 'failed' } });
      expect((await unlink(o.a.id, o.userId)).statusCode).toBe(200);
    });

    it('ruxsat, 2FA, sabab, ega almashgani va boshqa sahifasi qolgan odam', async () => {
      const o = await owned('Birinchi', '+998905550123');
      const second = await artist('Ikkinchi');
      await fx.prisma.artistMember.create({
        data: { artistId: second.id, userId: o.userId, role: 'owner' },
      });
      expect((await unlink(o.a.id, o.userId, cat.at)).statusCode).toBe(403);
      expect((await unlink(o.a.id, o.userId, o.at)).statusCode).toBe(403);
      expect((await unlink(o.a.id, o.userId, admin.at, ' ')).statusCode).toBe(400);
      expect((await unlink(o.a.id, cat.userId)).json().code).toBe('ARTIST_OWNER_CHANGED');
      const stale = await fx.staff('+998903000404', 'partners.manage');
      await fx.expireStepUp(stale.userId);
      const old = await unlink(o.a.id, o.userId, stale.at);
      expect([old.statusCode, old.json().code]).toEqual([403, 'STEP_UP_REQUIRED']);
      await flushRedis();
      expect((await unlink(o.a.id, o.userId)).statusCode).toBe(200);
      // Boshqa sahifasi bor: "artist" roli va u sahifa qoladi
      expect(await fx.prisma.userRole.count({ where: { userId: o.userId, role: 'artist' } })).toBe(
        1,
      );
      expect(
        (await studio(`/payout/balance?mode=artist&artistId=${second.id}`, o.at)).statusCode,
      ).toBe(200);
      expect((await unlink(crypto.randomUUID(), o.userId)).statusCode).toBe(404);
    });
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
