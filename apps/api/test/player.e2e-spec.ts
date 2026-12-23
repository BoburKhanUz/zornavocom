import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeCatalog, makeTrack, makeUser, setSetting, type CatalogFixture, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Pleyer: stream huquqi, skip limiti, hudud, offline', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let cat: CatalogFixture;
  let free: TestUser;
  let premium: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cat = await makeCatalog(app);
    await setSetting(app, 'all_free_mode', false);
    free = await makeUser(app, { name: 'Free', country: 'UZ' });
    premium = await makeUser(app, { name: 'Prem', premium: true, country: 'UZ' });
  });

  after(async () => {
    await app.close();
  });

  const stream = (u: TestUser, id: string, qs = '') => http({ method: 'GET', url: `/tracks/${id}/stream${qs}`, headers: u.headers });

  it('sifat tarif bo\'yicha: bepul 128 (normal), premium 256 (high)', async () => {
    const f = await stream(free, cat.trackIds[0]);
    expect(f.statusCode).toBe(200);
    expect(f.json()).toMatchObject({ type: 'hls', quality: 'normal', trackId: cat.trackIds[0], skipsRemaining: null, adDue: false });
    expect(f.json().url).toContain(`/hls/${cat.trackIds[0]}/normal/index.m3u8?`);
    expect(f.json().url).toMatch(/sig=/);
    expect((await stream(premium, cat.trackIds[0])).json().quality).toBe('high');
    expect((await stream(free, cat.trackIds[0], '?quality=high')).json().code).toBe('QUALITY_NOT_ALLOWED');
    expect((await stream(premium, cat.trackIds[0], '?quality=low')).json().quality).toBe('low');
    expect((await stream(free, cat.trackIds[0], '?quality=ultra')).statusCode).toBe(400);
    expect((await http({ method: 'GET', url: `/tracks/${cat.trackIds[0]}/stream` })).statusCode).toBe(401);
  });

  it('loudness normallashtirish: gainDb variant LUFS/true peak va loudness_target_lufs sozlamasidan', async () => {
    const t = cat.trackIds[0];
    expect((await stream(premium, t)).json().gainDb).toBeNull(); // o'lchanmagan
    const track = await prisma.track.findUniqueOrThrow({ where: { id: t }, select: { audioAssetId: true } });
    await prisma.mediaAsset.updateMany({ where: { parentId: track.audioAssetId!, kind: 'audio_stream' }, data: { loudnessLufs: -20, truePeakDb: -10 } });
    expect((await stream(premium, t)).json().gainDb).toBe(6);
    await setSetting(app, 'loudness_target_lufs', -16);
    expect((await stream(premium, t)).json().gainDb).toBe(4);
    await setSetting(app, 'loudness_target_lufs', -14);
    await prisma.mediaAsset.updateMany({ where: { parentId: track.audioAssetId!, kind: 'audio_stream' }, data: { loudnessLufs: null, truePeakDb: null } });
  });

  it('afzal sifat (PATCH /me audioQuality) tarif chegarasida', async () => {
    await http({ method: 'PATCH', url: '/me', headers: premium.headers, payload: { audioQuality: 'low' } });
    expect((await stream(premium, cat.trackIds[0])).json().quality).toBe('low');
    await http({ method: 'PATCH', url: '/me', headers: premium.headers, payload: { audioQuality: 'auto' } });
    expect((await stream(premium, cat.trackIds[0])).json().quality).toBe('high');
  });

  it('skip limiti bepul foydalanuvchiga (server tomonda), premium cheksiz', async () => {
    await setSetting(app, 'free_skip_limit_per_hour', 2);
    const a = (await stream(free, cat.trackIds[0])).json();
    expect(a.skipsRemaining).toBe(2);
    expect((await stream(free, cat.trackIds[1], '?skip=1')).json().skipsRemaining).toBe(1);
    expect((await stream(free, cat.trackIds[2], '?skip=1')).json().skipsRemaining).toBe(0);
    const blocked = await stream(free, cat.trackIds[3], '?skip=1');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: 'SKIP_LIMIT_REACHED', details: { limit: 2 } });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // skip'siz (trek tugadi) ijro davom etadi
    expect((await stream(free, cat.trackIds[3])).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) expect((await stream(premium, cat.trackIds[i % 4], '?skip=1')).statusCode).toBe(200);
    const ent = (await http({ method: 'GET', url: '/player/entitlements', headers: free.headers })).json();
    expect(ent).toMatchObject({ premium: false, maxQuality: 'normal', skipLimitPerHour: 2, skipsRemaining: 0, offline: { allowed: false } });
    await setSetting(app, 'free_skip_limit_per_hour', 0);
    expect((await stream(free, cat.trackIds[3], '?skip=1')).json().skipsRemaining).toBeNull();
  });

  it('18+ filtri', async () => {
    expect((await stream(free, cat.explicitTrackId)).statusCode).toBe(200);
    await http({ method: 'PATCH', url: '/me', headers: free.headers, payload: { hideExplicit: true } });
    const r = await stream(free, cat.explicitTrackId);
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('EXPLICIT_CONTENT_HIDDEN');
    await http({ method: 'PATCH', url: '/me', headers: free.headers, payload: { hideExplicit: false } });
  });

  it('hudud cheklovi (release_availability: trek va albom)', async () => {
    const t = cat.trackIds[1];
    await prisma.releaseAvailability.create({ data: { trackId: t, mode: 'include', territories: ['KZ'] } });
    expect((await stream(free, t)).json().code).toBe('NOT_AVAILABLE_IN_REGION');
    await prisma.releaseAvailability.deleteMany({ where: { trackId: t } });
    await prisma.releaseAvailability.create({ data: { albumId: cat.albumId, mode: 'exclude', territories: ['UZ'] } });
    expect((await stream(free, t)).json().code).toBe('NOT_AVAILABLE_IN_REGION');
    // muddati tugagan qoida amal qilmaydi
    await prisma.releaseAvailability.updateMany({ where: { albumId: cat.albumId }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await stream(free, t)).statusCode).toBe(200);
    await prisma.releaseAvailability.deleteMany({});
  });

  it('rejalashtirilgan reliz va Premium erta kirish', async () => {
    const future = new Date(Date.now() + 86_400_000);
    const early = await makeTrack(app, { artistId: cat.artistId, releaseAt: future, earlyAccessAt: new Date(Date.now() - 1000) });
    expect((await stream(free, early)).statusCode).toBe(404);
    expect((await stream(premium, early)).statusCode).toBe(200);
    const noAudio = await prisma.track.create({ data: { slug: 'no-audio', title: 'N', durationMs: 1000, status: 'published', rightsHolderType: 'artist', ownerArtistId: cat.artistId } });
    expect((await stream(free, noAudio.id)).json().code).toBe('AUDIO_NOT_READY');
  });

  it('reklama navbati: ad_frequency_tracks dan keyin adDue', async () => {
    await setSetting(app, 'ads_enabled', true);
    await setSetting(app, 'ad_frequency_tracks', 2);
    await flushRedis();
    expect((await stream(free, cat.trackIds[0])).json().adDue).toBe(false);
    expect((await stream(free, cat.trackIds[1])).json().adDue).toBe(true);
    expect((await stream(premium, cat.trackIds[1])).json().adDue).toBe(false);
    await setSetting(app, 'ads_enabled', false);
  });

  it('offline: faqat Premium, qurilmaga bog\'langan, qurilmalar limiti, tekshiruv', async () => {
    const t = cat.trackIds[0];
    expect((await http({ method: 'POST', url: '/downloads', headers: free.headers, payload: { trackId: t } })).json().code).toBe('PREMIUM_REQUIRED');
    const noDevice = { authorization: premium.headers.authorization };
    expect((await http({ method: 'POST', url: '/downloads', headers: noDevice, payload: { trackId: t } })).json().code).toBe('DEVICE_ID_REQUIRED');

    const d = await http({ method: 'POST', url: '/downloads', headers: premium.headers, payload: { trackId: t } });
    expect(d.statusCode).toBe(201);
    const lic = d.json();
    expect(lic).toMatchObject({ trackId: t, status: 'active', quality: 'high', keyVersion: 1 });
    expect(new Date(lic.licenseExpiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(lic.url).toContain('/high/index.m3u8');

    // boshqa qurilmalar: limit 2
    await setSetting(app, 'offline_max_devices', 2);
    const dev2 = { ...premium.headers, 'x-device-id': 'second-device-123' };
    const dev3 = { ...premium.headers, 'x-device-id': 'third-device-1234' };
    expect((await http({ method: 'POST', url: '/downloads', headers: dev2, payload: { trackId: t } })).statusCode).toBe(201);
    const over = await http({ method: 'POST', url: '/downloads', headers: dev3, payload: { trackId: t } });
    expect(over.statusCode).toBe(409);
    expect(over.json()).toMatchObject({ code: 'OFFLINE_DEVICE_LIMIT', details: { maxDevices: 2 } });

    // ro'yxat: faqat shu qurilmadagilar
    const list = (await http({ method: 'GET', url: '/downloads', headers: premium.headers })).json();
    expect(list.items.map((x: { id: string }) => x.id)).toEqual([lic.id]);

    // boshqa qurilma / boshqa foydalanuvchi litsenziyani yangilay olmaydi (IDOR → 404)
    expect((await http({ method: 'POST', url: `/downloads/${lic.id}/renew`, headers: dev2 })).statusCode).toBe(404);
    expect((await http({ method: 'DELETE', url: `/downloads/${lic.id}`, headers: free.headers })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/downloads/${lic.id}/renew`, headers: premium.headers })).statusCode).toBe(201);

    // tekshiruv: Premium tugasa — hammasi bekor
    const v1 = (await http({ method: 'POST', url: '/downloads/validate', headers: premium.headers, payload: { ids: [lic.id, '01a29e04-0000-7000-8000-000000000000'] } })).json();
    expect(v1.valid.map((x: { id: string }) => x.id)).toEqual([lic.id]);
    expect(v1.revoked).toEqual([{ id: '01a29e04-0000-7000-8000-000000000000', reason: 'not_found' }]);
    await prisma.user.update({ where: { id: premium.id }, data: { premiumUntil: new Date(Date.now() - 1000) } });
    const v2 = (await http({ method: 'POST', url: '/downloads/validate', headers: premium.headers, payload: { ids: [lic.id] } })).json();
    expect(v2).toEqual({ valid: [], revoked: [{ id: lic.id, reason: 'premium_required' }] });
    expect((await prisma.download.findUnique({ where: { id: lic.id } }))!.status).toBe('revoked');
    await prisma.user.update({ where: { id: premium.id }, data: { premiumUntil: new Date(Date.now() + 86_400_000) } });

    // o'chirish
    const second = (await http({ method: 'GET', url: '/downloads', headers: dev2 })).json().items[0];
    expect((await http({ method: 'DELETE', url: `/downloads/${second.id}`, headers: dev2 })).json()).toEqual({ revoked: true });
    expect((await http({ method: 'POST', url: '/downloads', headers: premium.headers, payload: { trackId: 'x' } })).statusCode).toBe(400);
  });

  it('"hamma bepul" rejimi — Premium huquqlari hammaga', async () => {
    await setSetting(app, 'all_free_mode', true);
    expect((await stream(free, cat.trackIds[0])).json().quality).toBe('high');
    const ent = (await http({ method: 'GET', url: '/player/entitlements', headers: free.headers })).json();
    expect(ent).toMatchObject({ premium: true, allFreeMode: true, adsEnabled: false, offline: { allowed: true } });
  });
});
