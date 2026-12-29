/**
 * Erta tinglash (presale): studio → moderatsiya → sotuv → mahalliy provayder checkout → xarid ochilishi
 * (qo'llab-quvvatlovchi raqami, alohida ledger) → pleyer va AES kalit qoidalari (oqim himoyasi) → bekor qilish va
 * avtomatik qaytarish. Kalit qoidalari: xaridor premyeradan oldin oladi; xaridor emas — 404; Premium erta kirish
 * oynasi — ruxsat; preview kaliti — har kim (grant tokeni bilan); token muddati; rate limit; qurilmalar limiti.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { randomBytes, randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { STREAM_KEY_TOKEN_HEADER } from '@zornavo/shared';
import { PaymentsService } from '../src/billing/payments.service';
import { ProviderRegistry } from '../src/billing/providers/provider.registry';
import type { PaymentProviderAdapter } from '../src/billing/providers/provider.types';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import type { AuthUser } from '../src/common/security/auth-user';
import { PresaleJobsService } from '../src/presale/presale-jobs.service';
import { PresaleService } from '../src/presale/presale.service';
import { StreamProtectionService } from '../src/presale/stream-protection.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeUser, setSetting, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const DAY = 86_400_000;
const asAuth = (u: TestUser, extra: Partial<AuthUser> = {}): AuthUser =>
  ({
    id: u.id,
    sessionId: randomUUID(),
    roles: ['listener'],
    mfa: true,
    mfaEnabled: false,
    via: 'bearer',
    ...extra,
  }) as AuthUser;

describe('Erta tinglash (presale)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let presales: PresaleService;
  let jobs: PresaleJobsService;
  let registry: ProviderRegistry;
  let realClick: PaymentProviderAdapter;
  const refunds: string[] = [];
  const raw = randomBytes(16);
  const previewRaw = randomBytes(16);

  let owner: TestUser; // artist egasi
  let buyer: TestUser;
  let other: TestUser; // xaridor emas
  let premium: TestUser; // Premium (erta kirish oynasi)
  let artistId = '';
  let albumId = '';
  let trackId = '';
  let keyId = '';
  let presaleId = '';
  let previewKeyId = '';

  async function withKey(
    parentId: string,
    kind: 'audio_stream' | 'audio_preview',
    secret: Buffer,
    quality: 'normal' | null = 'normal',
  ) {
    const key = await prisma.mediaEncryptionKey.create({ data: { keyEnc: 'x' } });
    await prisma.mediaEncryptionKey.update({
      where: { id: key.id },
      data: { keyEnc: app.get(FieldEncryptionService).encrypt(secret.toString('base64'), key.id) },
    });
    const asset = await prisma.mediaAsset.create({
      data: {
        kind,
        usage: 'track_audio',
        status: 'ready',
        bucket: 'media',
        storageKey: `hls/${key.id}/index.m3u8`,
        audioQuality: quality,
        parentId,
        encryptionKeyId: key.id,
        durationMs: 30_000,
      },
    });
    return { keyId: key.id, assetId: asset.id };
  }

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    presales = app.get(PresaleService);
    jobs = app.get(PresaleJobsService);
    registry = app.get(ProviderRegistry);
    await resetDb(prisma);
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'presale_enabled', true);
    await setSetting(app, 'billing_enabled_providers', ['click']);
    await setSetting(app, 'presale_store_products', {
      ios: [{ productId: 'zn.presale.t10', priceUzs: 10_000 }],
      android: [],
    });
    realClick = registry.get('click')!;
    registry.override('click', {
      provider: 'click',
      isConfigured: () => true,
      createRedirect: async ({ payment }) => `https://pay.example.invalid/${payment.orderRef}`,
      refund: async (payment) => {
        refunds.push(payment.id);
        return { providerRefundId: `r-${payment.orderRef}`, status: 'succeeded' };
      },
    });

    owner = await makeUser(app, { roles: ['listener', 'artist'] });
    buyer = await makeUser(app);
    other = await makeUser(app);
    premium = await makeUser(app, { premium: true });
    const s = randomBytes(3).toString('hex');
    const artist = await prisma.artist.create({
      data: { slug: `ps-${s}`, name: 'Presale Artist' },
    });
    artistId = artist.id;
    await prisma.artistMember.create({ data: { artistId, userId: owner.id, role: 'owner' } });
    const album = await prisma.album.create({
      data: {
        slug: `ps-alb-${s}`,
        title: 'Kelajak',
        type: 'single',
        status: 'draft',
        rightsHolderType: 'artist',
        ownerArtistId: artistId,
        trackCount: 1,
        artists: { create: { artistId } },
      },
    });
    albumId = album.id;
    const original = await prisma.mediaAsset.create({
      data: {
        kind: 'audio_original',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'orig',
        storageKey: `orig/${randomUUID()}.wav`,
      },
    });
    const track = await prisma.track.create({
      data: {
        slug: `ps-t-${s}`,
        title: 'Kelajak',
        durationMs: 180_000,
        status: 'draft',
        audioAssetId: original.id,
        rightsHolderType: 'artist',
        ownerArtistId: artistId,
        artists: { create: { artistId, role: 'primary' } },
      },
    });
    trackId = track.id;
    await prisma.releaseTrack.create({ data: { albumId, trackId, position: 1 } });
    keyId = (await withKey(original.id, 'audio_stream', raw)).keyId;
  });

  after(async () => {
    registry.override('click', realClick);
    await app.close();
  });

  it("studio: narx oralig'i, oyna va huquq kafolati tekshiriladi; yaratish va yuborish", async () => {
    const startsAt = new Date(Date.now() + 60_000).toISOString();
    const premiereAt = new Date(Date.now() + 7 * DAY).toISOString();
    const low = await http({
      method: 'POST',
      url: '/studio/presales',
      headers: owner.headers,
      payload: {
        albumId,
        priceUzs: 100,
        allowPayMore: true,
        startsAt,
        premiereAt,
        rightsWarrantyAccepted: true,
      },
    });
    expect(low.statusCode).toBe(400);
    expect(low.json().code).toBe('PRESALE_PRICE_OUT_OF_RANGE');
    const long = await http({
      method: 'POST',
      url: '/studio/presales',
      headers: owner.headers,
      payload: {
        albumId,
        priceUzs: 10_000,
        allowPayMore: true,
        startsAt,
        premiereAt: new Date(Date.now() + 90 * DAY).toISOString(),
        rightsWarrantyAccepted: true,
      },
    });
    expect(long.json().code).toBe('PRESALE_WINDOW_INVALID');
    const foreign = await http({
      method: 'POST',
      url: '/studio/presales',
      headers: other.headers,
      payload: {
        albumId,
        priceUzs: 10_000,
        allowPayMore: true,
        startsAt,
        premiereAt,
        rightsWarrantyAccepted: true,
      },
    });
    expect([403, 404]).toContain(foreign.statusCode);

    const created = await http({
      method: 'POST',
      url: '/studio/presales',
      headers: owner.headers,
      payload: {
        albumId,
        priceUzs: 10_000,
        allowPayMore: true,
        startsAt,
        premiereAt,
        rightsWarrantyAccepted: false,
      },
    });
    expect(created.statusCode).toBe(201);
    presaleId = created.json().id;
    expect(created.json()).toMatchObject({
      status: 'draft',
      priceUzs: 10_000,
      editable: true,
      labelApproval: 'not_required',
    });
    // Albom reliz vaqti premyeraga tenglandi.
    expect(
      (await prisma.album.findUniqueOrThrow({ where: { id: albumId } })).releaseAt?.toISOString(),
    ).toBe(premiereAt);

    const noRights = await http({
      method: 'POST',
      url: `/studio/presales/${presaleId}/submit`,
      headers: owner.headers,
    });
    expect(noRights.json().code).toBe('PRESALE_RIGHTS_REQUIRED');
    await http({
      method: 'PATCH',
      url: `/studio/presales/${presaleId}`,
      headers: owner.headers,
      payload: { rightsWarrantyAccepted: true },
    });
    const submitted = await http({
      method: 'POST',
      url: `/studio/presales/${presaleId}/submit`,
      headers: owner.headers,
    });
    expect(submitted.statusCode).toBe(200);
    expect(submitted.json().status).toBe('pending_review');
    const again = await http({
      method: 'PATCH',
      url: `/studio/presales/${presaleId}`,
      headers: owner.headers,
      payload: { priceUzs: 12_000 },
    });
    expect(again.json().code).toBe('PRESALE_NOT_EDITABLE');
  });

  it('moderatsiya: rad etishga sabab shart; tasdiqlangach sweep albom moderatsiyasini kutadi, keyin live', async () => {
    const reject = await http({
      method: 'POST',
      url: `/admin/presales/${presaleId}/decision`,
      headers: other.headers,
      payload: { decision: 'approve' },
    });
    expect(reject.statusCode).toBe(403);
    const moderator = asAuth(other, { roles: ['staff'] });
    await presales.moderate(moderator, presaleId, { decision: 'approve' });
    expect((await prisma.presale.findUniqueOrThrow({ where: { id: presaleId } })).status).toBe(
      'approved',
    );
    // Sotuv vaqti kelgan, lekin albom hali moderatsiyada — live emas.
    await prisma.presale.update({
      where: { id: presaleId },
      data: { startsAt: new Date(Date.now() - 1000) },
    });
    expect((await jobs.sweep()).wentLive).toBe(0);
    // Albom tasdiqlandi (moderatsiya: kelajakdagi reliz → scheduled).
    await prisma.album.update({ where: { id: albumId }, data: { status: 'scheduled' } });
    await prisma.track.update({
      where: { id: trackId },
      data: { status: 'scheduled', releaseAt: new Date(Date.now() + 7 * DAY) },
    });
    expect((await jobs.sweep()).wentLive).toBe(1);
    const view = await http({
      method: 'GET',
      url: `/presales/${presaleId}`,
      headers: buyer.headers,
    });
    expect(view.statusCode).toBe(200);
    expect(view.json()).toMatchObject({
      status: 'live',
      priceUzs: 10_000,
      me: { purchased: false, isOwner: false },
      purchase: { channel: 'local', providers: ['click'] },
    });
    // Bosh sahifa "Premyeralar".
    const prem = await http({ method: 'GET', url: '/presales/premieres' });
    expect(prem.json().items.map((i: { id: string }) => i.id)).toContain(presaleId);
  });

  it('pleyer va kalit: premyeradan oldin xaridor emas — 404, Premium erta kirishsiz — 404', async () => {
    expect(
      (await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: other.headers }))
        .statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'GET', url: `/media/keys/${keyId}`, headers: other.headers }))
        .statusCode,
    ).toBe(404);
    expect((await http({ method: 'GET', url: `/media/keys/${keyId}` })).statusCode).toBe(401);
    expect(
      (await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: premium.headers }))
        .statusCode,
    ).toBe(404);
    // Treklar ro'yxati ham faqat xaridorga.
    expect(
      (await http({ method: 'GET', url: `/presales/${presaleId}/tracks`, headers: other.headers }))
        .statusCode,
    ).toBe(403);
    expect((await http({ method: 'GET', url: `/presales/${presaleId}/tracks` })).statusCode).toBe(
      403,
    );
  });

  it("checkout: o'z relizini sotib olish taqiqlangan; ko'proq to'lash chegarasi; redirect", async () => {
    const self = await http({
      method: 'POST',
      url: `/presales/${presaleId}/checkout`,
      headers: owner.headers,
      payload: { provider: 'click' },
    });
    expect(self.json().code).toBe('PRESALE_SELF_PURCHASE');
    const tooMuch = await http({
      method: 'POST',
      url: `/presales/${presaleId}/checkout`,
      headers: buyer.headers,
      payload: { provider: 'click', payMoreUzs: 1_000_000 },
    });
    expect(tooMuch.json().code).toBe('PRESALE_PAY_MORE_TOO_HIGH');
    const store = await http({
      method: 'POST',
      url: `/presales/${presaleId}/checkout`,
      headers: buyer.headers,
      payload: { provider: 'click', platform: 'ios' },
    });
    expect(store.json().code).toBe('PRESALE_CHANNEL_DISABLED');
    const r = await http({
      method: 'POST',
      url: `/presales/${presaleId}/checkout`,
      headers: buyer.headers,
      payload: { provider: 'click', payMoreUzs: 10_000 },
    });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body).toMatchObject({ kind: 'redirect', provider: 'click', amountMinor: 2_000_000 });
    expect(body.redirectUrl).toMatch(/^https:\/\/pay\.example\.invalid\//);
    const pending = await http({
      method: 'GET',
      url: `/presales/purchases/${body.purchaseId}`,
      headers: buyer.headers,
    });
    expect(pending.json().status).toBe('pending');
    // Boshqa foydalanuvchi xarid holatini ko'rmaydi (IDOR).
    expect(
      (
        await http({
          method: 'GET',
          url: `/presales/purchases/${body.purchaseId}`,
          headers: other.headers,
        })
      ).statusCode,
    ).toBe(404);

    // Provayder callback'i: pul yechildi.
    await app
      .get(PaymentsService)
      .markSucceeded(body.paymentId, { providerTransactionId: `click-${randomUUID()}` });
    const paid = await http({
      method: 'GET',
      url: `/presales/purchases/${body.purchaseId}`,
      headers: buyer.headers,
    });
    expect(paid.json()).toMatchObject({ status: 'paid', supporterNumber: 1, amountUzs: 20_000 });
    // Takroriy callback idempotent.
    await app.get(PaymentsService).markSucceeded(body.paymentId, {});
    expect(await prisma.presalePurchase.count({ where: { presaleId, status: 'paid' } })).toBe(1);

    // Alohida ledger: sotuv + komissiya (15%), royalti puliga kirmaydi.
    const ledger = await prisma.presaleLedgerEntry.findMany({
      where: { presaleId },
      orderBy: { type: 'asc' },
    });
    expect(ledger.map((l) => [l.type, Number(l.amountMinor)])).toEqual([
      ['sale', 2_000_000],
      ['commission', -300_000],
    ]);
    // Mahalliy provayder: `paidAt + presale_payout_hold_days` (14 kun), do'kon komissiyasi yo'q.
    const paidAt = (
      await prisma.presalePurchase.findFirstOrThrow({ where: { presaleId, status: 'paid' } })
    ).paidAt!;
    for (const l of ledger) expect(l.availableAt.getTime()).toBe(paidAt.getTime() + 14 * DAY);

    const dup = await http({
      method: 'POST',
      url: `/presales/${presaleId}/checkout`,
      headers: buyer.headers,
      payload: { provider: 'click' },
    });
    expect(dup.json().code).toBe('PRESALE_ALREADY_PURCHASED');
  });

  it('xaridor premyeradan oldin tinglaydi: grant kalit tokeni bilan, qisqa TTL, keshlanmaydigan havola', async () => {
    const s = await http({
      method: 'GET',
      url: `/tracks/${trackId}/stream`,
      headers: buyer.headers,
    });
    expect(s.statusCode).toBe(200);
    const grant = s.json();
    expect(grant.keyToken?.token).toBeTruthy();
    expect(grant.url).toContain('np=1');
    expect(Date.parse(grant.expiresAt) - Date.now()).toBeLessThanOrEqual(121_000);
    expect(grant.url).not.toMatch(/\.(mp3|wav|flac|m4a)(\?|$)/);

    // Tokensiz — rad.
    const noToken = await http({
      method: 'GET',
      url: `/media/keys/${keyId}`,
      headers: buyer.headers,
    });
    expect(noToken.statusCode).toBe(403);
    expect(noToken.json().code).toBe('STREAM_KEY_TOKEN_INVALID');
    // Tokenli — 16 bayt, keshlanmaydi.
    const ok = await http({
      method: 'GET',
      url: `/media/keys/${keyId}`,
      headers: { ...buyer.headers, [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.rawPayload.equals(raw)).toBe(true);
    expect(String(ok.headers['cache-control'])).toContain('no-store');
    expect(ok.headers['content-disposition']).toBeUndefined();
    // Boshqa foydalanuvchi xaridor tokenini ishlata olmaydi (token foydalanuvchiga bog'langan; u baribir 404).
    expect(
      (
        await http({
          method: 'GET',
          url: `/media/keys/${keyId}`,
          headers: { ...other.headers, [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token },
        })
      ).statusCode,
    ).toBe(404);
    // Boshqa qurilma (X-Device-Id) — token mos emas.
    const otherDevice = await http({
      method: 'GET',
      url: `/media/keys/${keyId}`,
      headers: {
        ...buyer.headers,
        'x-device-id': 'dev-stolen-e2e',
        [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token,
      },
    });
    expect(otherDevice.statusCode).toBe(403);
    // Native pleyer (bearer'siz): qurilmaga bog'langan token autentifikatsiya qiladi, X-Device-Id majburiy.
    const native = {
      'x-device-id': buyer.headers['x-device-id']!,
      [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token,
    };
    const nativeOk = await http({ method: 'GET', url: `/media/keys/${keyId}`, headers: native });
    expect(nativeOk.statusCode).toBe(200);
    expect(nativeOk.rawPayload.equals(raw)).toBe(true);
    expect(
      (
        await http({
          method: 'GET',
          url: `/media/keys/${keyId}`,
          headers: { [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'GET',
          url: `/media/keys/${keyId}`,
          headers: { ...native, 'x-device-id': 'dev-other-e2e' },
        })
      ).statusCode,
    ).toBe(401);
    // Token yangilash.
    const refreshed = await http({
      method: 'POST',
      url: `/media/key-token/${trackId}`,
      headers: buyer.headers,
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().token).toBeTruthy();
    expect(
      (await http({ method: 'POST', url: `/media/key-token/${trackId}`, headers: other.headers }))
        .statusCode,
    ).toBe(404);
    // Xaridorga treklar ro'yxati (audio URL'siz).
    const tracks = await http({
      method: 'GET',
      url: `/presales/${presaleId}/tracks`,
      headers: buyer.headers,
    });
    expect(tracks.statusCode).toBe(200);
    expect(tracks.json().items.map((t: { id: string }) => t.id)).toContain(trackId);
  });

  it("kalit tokeni muddati o'tsa — rad", async () => {
    const protection = app.get(StreamProtectionService);
    const session = await prisma.session.findFirstOrThrow({
      where: { userId: buyer.id },
      orderBy: { createdAt: 'desc' },
    });
    const old = await protection.issue(
      { sub: buyer.id, sid: session.id, device: buyer.deviceId },
      `t:${trackId}`,
      Date.now() - 3600_000,
    );
    const r = await http({
      method: 'GET',
      url: `/media/keys/${keyId}`,
      headers: { ...buyer.headers, [STREAM_KEY_TOKEN_HEADER]: old.token },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('STREAM_KEY_TOKEN_INVALID');
    // Soxta imzo.
    const fresh = await protection.issue(
      { sub: buyer.id, sid: session.id, device: buyer.deviceId },
      `t:${trackId}`,
    );
    const forged = `${fresh.token.split('.')[0]}.${'A'.repeat(43)}`;
    expect(
      (
        await http({
          method: 'GET',
          url: `/media/keys/${keyId}`,
          headers: { ...buyer.headers, [STREAM_KEY_TOKEN_HEADER]: forged },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("kalit so'rovlari rate limit (foydalanuvchi × trek) va anomaliya belgisi", async () => {
    await setSetting(app, 'stream_key_rate_per_minute', 3);
    await flushRedis();
    const t = (
      await http({ method: 'POST', url: `/media/key-token/${trackId}`, headers: buyer.headers })
    ).json().token as string;
    const codes: number[] = [];
    for (let i = 0; i < 5; i++)
      codes.push(
        (
          await http({
            method: 'GET',
            url: `/media/keys/${keyId}`,
            headers: { ...buyer.headers, [STREAM_KEY_TOKEN_HEADER]: t },
          })
        ).statusCode,
      );
    expect(codes.slice(0, 3)).toEqual([200, 200, 200]);
    expect(codes[3]).toBe(429);
    expect(
      await prisma.fraudFlag.count({ where: { targetId: buyer.id, rule: 'stream_key_burst' } }),
    ).toBe(1);
    await setSetting(app, 'stream_key_rate_per_minute', 30);
    await flushRedis();
  });

  it('bir vaqtdagi qurilmalar limiti (presale)', async () => {
    await setSetting(app, 'stream_presale_max_devices', 1);
    await flushRedis();
    expect(
      (await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: buyer.headers }))
        .statusCode,
    ).toBe(200);
    const second = await http({
      method: 'GET',
      url: `/tracks/${trackId}/stream`,
      headers: { ...buyer.headers, 'x-device-id': 'dev-second-e2e' },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe('STREAM_CONCURRENCY_LIMIT');
    await setSetting(app, 'stream_presale_max_devices', 2);
    await flushRedis();
  });

  it('Premium erta kirish oynasi ochilgach — Premium tinglovchi kalitni oladi', async () => {
    await prisma.track.update({
      where: { id: trackId },
      data: { earlyAccessAt: new Date(Date.now() - 60_000) },
    });
    const s = await http({
      method: 'GET',
      url: `/tracks/${trackId}/stream`,
      headers: premium.headers,
    });
    expect(s.statusCode).toBe(200);
    const k = await http({
      method: 'GET',
      url: `/media/keys/${keyId}`,
      headers: { ...premium.headers, [STREAM_KEY_TOKEN_HEADER]: s.json().keyToken.token },
    });
    expect(k.statusCode).toBe(200);
    // Bepul tinglovchi — hali ham yo'q.
    expect(
      (await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: other.headers }))
        .statusCode,
    ).toBe(404);
    await prisma.track.update({ where: { id: trackId }, data: { earlyAccessAt: null } });
  });

  it("artist jamoasi o'z relizini premyeradan oldin tinglaydi", async () => {
    expect(
      (await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: owner.headers }))
        .statusCode,
    ).toBe(200);
  });

  it("preview: alohida shifrlangan rendition, kalit har kimga faqat grant tokeni bilan; to'liq oqim kaliti emas", async () => {
    const notReady = await http({ method: 'POST', url: `/presales/${presaleId}/preview` });
    expect(notReady.json().code).toBe('PRESALE_PREVIEW_NOT_READY');
    const track = await prisma.track.findUniqueOrThrow({ where: { id: trackId } });
    const p = await withKey(track.audioAssetId!, 'audio_preview', previewRaw, null);
    previewKeyId = p.keyId;
    await prisma.presale.update({
      where: { id: presaleId },
      data: { previewAssetId: p.assetId, previewTrackId: trackId },
    });
    const anonHeaders = { 'x-device-id': 'dev-anon-e2e', 'user-agent': 'e2e' };
    const g = await http({
      method: 'POST',
      url: `/presales/${presaleId}/preview`,
      headers: anonHeaders,
    });
    expect(g.statusCode).toBe(200);
    const grant = g.json();
    expect(grant).toMatchObject({ type: 'hls', durationSec: 30, trackId });
    expect(grant.url).toContain('np=1');
    // Anonim: preview kaliti grant tokeni bilan.
    const k = await http({
      method: 'GET',
      url: `/media/keys/${previewKeyId}`,
      headers: { ...anonHeaders, [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token },
    });
    expect(k.statusCode).toBe(200);
    expect(k.rawPayload.equals(previewRaw)).toBe(true);
    // Tokensiz — rad; preview tokeni to'liq oqim kalitiga yaramaydi.
    expect(
      (await http({ method: 'GET', url: `/media/keys/${previewKeyId}`, headers: anonHeaders }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'GET',
          url: `/media/keys/${keyId}`,
          headers: { ...other.headers, [STREAM_KEY_TOKEN_HEADER]: grant.keyToken.token },
        })
      ).statusCode,
    ).toBe(404);
    // Konversiya statistikasi.
    const dash = await http({
      method: 'GET',
      url: `/studio/presales/${presaleId}/dashboard`,
      headers: owner.headers,
    });
    expect(dash.statusCode).toBe(200);
    expect(dash.json()).toMatchObject({
      salesCount: 1,
      grossUzs: 20_000,
      commissionUzs: 3_000,
      netUzs: 17_000,
      payMoreCount: 1,
      previewListeners: 1,
    });
  });

  it("ommaviy javoblar va sahifa ma'lumotlarida to'g'ridan-to'g'ri audio fayl havolasi yo'q", async () => {
    const bodies = [
      (
        await http({ method: 'GET', url: `/presales/${presaleId}`, headers: buyer.headers })
      ).rawPayload.toString('utf8'),
      (await http({ method: 'GET', url: `/presales/${presaleId}` })).rawPayload.toString('utf8'),
      (await http({ method: 'GET', url: '/presales/premieres' })).rawPayload.toString('utf8'),
      (await http({ method: 'POST', url: `/presales/${presaleId}/preview` })).rawPayload.toString(
        'utf8',
      ),
      (
        await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: buyer.headers })
      ).rawPayload.toString('utf8'),
      (
        await http({ method: 'GET', url: `/presales/${presaleId}/tracks`, headers: buyer.headers })
      ).rawPayload.toString('utf8'),
    ];
    for (const b of bodies) {
      expect(b).not.toMatch(/https?:\/\/[^"\s]+\.(mp3|wav|flac|m4a|aac|ogg)(\?|"|$)/i);
      expect(b).not.toContain('orig/');
    }
  });

  it('nishon: "#N qo\'llab-quvvatlovchi"', async () => {
    const mine = await http({
      method: 'GET',
      url: `/me/supporter-badges?trackId=${trackId}`,
      headers: buyer.headers,
    });
    expect(mine.json().items).toEqual([
      expect.objectContaining({ presaleId, supporterNumber: 1, albumTitle: 'Kelajak' }),
    ]);
    const pub = await http({ method: 'GET', url: `/users/${buyer.id}/supporter-badges` });
    expect(pub.json().items).toHaveLength(1);
    const view = await http({
      method: 'GET',
      url: `/presales/${presaleId}`,
      headers: buyer.headers,
    });
    expect(view.json().me).toMatchObject({ purchased: true, supporterNumber: 1 });
  });

  it("maxfiylik: nishonlarni ommaviy profilda yashirish (standart — ko'rinadi)", async () => {
    const me0 = await http({ method: 'GET', url: '/me', headers: buyer.headers });
    expect(me0.json().preferences.showSupporterBadges).toBe(true);
    const off = await http({
      method: 'PATCH',
      url: '/me',
      headers: buyer.headers,
      payload: { showSupporterBadges: false },
    });
    expect(off.statusCode).toBe(200);
    expect(off.json().preferences).toMatchObject({
      showSupporterBadges: false,
      audioQuality: 'auto',
    });
    // Ommaviy profil — bo'sh (mehmon ham, boshqa foydalanuvchi ham); o'zining ro'yxati (/me) saqlanadi
    expect(
      (await http({ method: 'GET', url: `/users/${buyer.id}/supporter-badges` })).json(),
    ).toEqual({ items: [] });
    expect(
      (
        await http({
          method: 'GET',
          url: `/users/${buyer.id}/supporter-badges`,
          headers: other.headers,
        })
      ).json(),
    ).toEqual({ items: [] });
    expect(
      (await http({ method: 'GET', url: '/me/supporter-badges', headers: buyer.headers })).json()
        .items,
    ).toHaveLength(1);
    // Boshqa sozlama o'zgarsa yashirish saqlanadi
    await http({
      method: 'PATCH',
      url: '/me',
      headers: buyer.headers,
      payload: { audioQuality: 'high' },
    });
    expect(
      (await http({ method: 'GET', url: `/users/${buyer.id}/supporter-badges` })).json(),
    ).toEqual({ items: [] });
    const on = await http({
      method: 'PATCH',
      url: '/me',
      headers: buyer.headers,
      payload: { showSupporterBadges: true },
    });
    expect(on.json().preferences.showSupporterBadges).toBe(true);
    expect(
      (await http({ method: 'GET', url: `/users/${buyer.id}/supporter-badges` })).json().items,
    ).toHaveLength(1);
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/me',
          headers: buyer.headers,
          payload: { showSupporterBadges: 'no' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('eslatma: −24 soat xaridor va obunachilarga bir marta', async () => {
    expect(
      (
        await http({ method: 'POST', url: `/presales/${presaleId}/remind`, headers: other.headers })
      ).json(),
    ).toEqual({ reminded: true });
    await prisma.presale.update({
      where: { id: presaleId },
      data: { premiereAt: new Date(Date.now() + 20 * 3600_000) },
    });
    const r1 = await jobs.sweep();
    expect(r1.reminded24).toBe(2);
    expect((await jobs.sweep()).reminded24).toBe(0);
    expect(
      await prisma.notification.count({
        where: { userId: buyer.id, titleKey: 'notifications.presale.premiere_24h_buyer' },
      }),
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: { userId: other.id, titleKey: 'notifications.presale.premiere_24h' },
      }),
    ).toBe(1);
  });

  it("premyera 7 kundan ko'p kechiksa — bekor va avtomatik qaytarish (kirish yopiladi)", async () => {
    const p = await prisma.presale.findUniqueOrThrow({ where: { id: presaleId } });
    await prisma.presale.update({
      where: { id: presaleId },
      data: {
        originalPremiereAt: p.premiereAt,
        premiereAt: new Date(p.premiereAt.getTime() + 8 * DAY),
      },
    });
    const r = await jobs.sweep();
    expect(r.cancelledDelayed).toBe(1);
    expect((await prisma.presale.findUniqueOrThrow({ where: { id: presaleId } })).status).toBe(
      'cancelled',
    );
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { presaleId, userId: buyer.id },
    });
    expect(await jobs.refundOne(purchase.id, 'presale_cancelled: premiere_delayed')).toBe(
      'refunded',
    );
    const after = await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    expect(after).toMatchObject({ status: 'refunded', refundState: 'refunded' });
    expect(refunds).toHaveLength(1);
    const ledger = await prisma.presaleLedgerEntry.findMany({ where: { purchaseId: purchase.id } });
    expect(ledger.reduce((a, l) => a + Number(l.amountMinor), 0)).toBe(0);
    // Kirish yopildi.
    expect(
      (await http({ method: 'GET', url: `/tracks/${trackId}/stream`, headers: buyer.headers }))
        .statusCode,
    ).toBe(404);
    // Takroriy qaytarish — o'tkazib yuboriladi.
    expect(await jobs.refundOne(purchase.id, 'again')).toBe('skipped');
  });

  it('reliz chiqqach (premyera) — hamma uchun ochiq, kalit tokeni talab qilinmaydi', async () => {
    await prisma.track.update({
      where: { id: trackId },
      data: {
        status: 'published',
        publishedAt: new Date(),
        releaseAt: new Date(Date.now() - 1000),
      },
    });
    await prisma.album.update({
      where: { id: albumId },
      data: { status: 'published', releaseAt: new Date(Date.now() - 1000) },
    });
    const s = await http({
      method: 'GET',
      url: `/tracks/${trackId}/stream`,
      headers: other.headers,
    });
    expect(s.statusCode).toBe(200);
    // Mobil ilovaga token baribir beriladi (native pleyer uchun), lekin bearer bilan kalit tokensiz ham ochiq.
    expect(typeof s.json().keyToken?.token).toBe('string');
    expect(
      (await http({ method: 'GET', url: `/media/keys/${keyId}`, headers: other.headers }))
        .statusCode,
    ).toBe(200);
  });
});
