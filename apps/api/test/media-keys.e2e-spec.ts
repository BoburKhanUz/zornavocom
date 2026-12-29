/**
 * HLS kaliti (`GET /media/keys/:id`): chop etilgan trek — tinglovchiga; tekshiruvdagi trek — faqat
 * `moderation.review` xodimiga (admin moderatsiya oldindan tinglashi shifrlangan HLS'ni ishlatadi).
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { randomBytes } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('HLS kalitlari', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  let moderator: TestAdmin;
  let finance: TestAdmin;
  let listener: { userId: string; at: string };
  const raw = randomBytes(16);
  let draftKeyId = '';
  let publishedKeyId = '';

  /** Trek + shifrlangan `normal` HLS varianti; kalit ID'sini qaytaradi. */
  async function trackWithKey(
    status: 'published' | 'in_review',
    artistId: string,
  ): Promise<string> {
    const original = await prisma.mediaAsset.create({
      data: {
        kind: 'audio_original',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'orig',
        storageKey: `orig/${randomBytes(6).toString('hex')}.wav`,
      },
    });
    await prisma.track.create({
      data: {
        slug: `k-${randomBytes(4).toString('hex')}`,
        title: 'Kalit treki',
        durationMs: 120_000,
        status,
        publishedAt: status === 'published' ? new Date() : null,
        audioAssetId: original.id,
        rightsHolderType: 'artist',
        ownerArtistId: artistId,
        artists: { create: { artistId, role: 'primary' } },
      },
    });
    const key = await prisma.mediaEncryptionKey.create({ data: { keyEnc: 'x' } });
    await prisma.mediaEncryptionKey.update({
      where: { id: key.id },
      data: { keyEnc: app.get(FieldEncryptionService).encrypt(raw.toString('base64'), key.id) },
    });
    await prisma.mediaAsset.create({
      data: {
        kind: 'audio_stream',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'media',
        storageKey: `hls/${key.id}/normal/index.m3u8`,
        audioQuality: 'normal',
        parentId: original.id,
        encryptionKeyId: key.id,
      },
    });
    return key.id;
  }

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    moderator = await h.makeAdmin('+998903600001', 'moderation.review');
    finance = await h.makeAdmin('+998903600002', 'royalty.read');
    listener = await h.makeUser('+998903600003');
    const artist = await prisma.artist.create({
      data: { slug: `kalit-${randomBytes(3).toString('hex')}`, name: 'Kalit Artist' },
    });
    draftKeyId = await trackWithKey('in_review', artist.id);
    publishedKeyId = await trackWithKey('published', artist.id);
  });

  after(async () => {
    await app.close();
  });

  it('chop etilgan trek kaliti tinglovchiga beriladi', async () => {
    const r = await http({
      method: 'GET',
      url: `/media/keys/${publishedKeyId}`,
      headers: bearer(listener.at),
    });
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.equals(raw)).toBe(true);
  });

  it("mobil ilova: oddiy trek oqimi kalit tokeni bilan keladi va native pleyer kalitni bearer'siz oladi", async () => {
    const device = 'qurilma-0001';
    const variant = await prisma.mediaAsset.findFirstOrThrow({
      where: { encryptionKeyId: publishedKeyId },
    });
    const track = await prisma.track.findFirstOrThrow({
      where: { audioAssetId: variant.parentId! },
    });
    const s = await http({
      method: 'GET',
      url: `/tracks/${track.id}/stream`,
      headers: { ...bearer(listener.at), 'x-device-id': device },
    });
    expect(s.statusCode).toBe(200);
    const token = s.json().keyToken?.token as string;
    expect(typeof token).toBe('string');
    const key = (headers: Record<string, string>, id = publishedKeyId) =>
      http({ method: 'GET', url: `/media/keys/${id}`, headers });
    const ok = await key({ 'x-zn-key-token': token, 'x-device-id': device });
    expect(ok.statusCode).toBe(200);
    expect(ok.rawPayload.equals(raw)).toBe(true);
    // Tokensiz, boshqa qurilmadan va boshqa trek uchun — berilmaydi.
    expect((await key({ 'x-device-id': device })).statusCode).toBe(401);
    expect((await key({ 'x-zn-key-token': token, 'x-device-id': 'boshqa-0002' })).statusCode).toBe(
      401,
    );
    expect(
      (await key({ 'x-zn-key-token': token, 'x-device-id': device }, draftKeyId)).statusCode,
    ).not.toBe(200);
  });

  it('tekshiruvdagi trek kaliti tinglovchiga va boshqa xodimga berilmaydi', async () => {
    expect(
      (
        await http({
          method: 'GET',
          url: `/media/keys/${draftKeyId}`,
          headers: bearer(listener.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'GET', url: `/media/keys/${draftKeyId}`, headers: bearer(finance.at) }))
        .statusCode,
    ).toBe(404);
  });

  it('moderator tekshiruvdagi trek kalitini oladi (oldindan tinglash)', async () => {
    const r = await http({
      method: 'GET',
      url: `/media/keys/${draftKeyId}`,
      headers: bearer(moderator.at),
    });
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.equals(raw)).toBe(true);
  });
});
