/**
 * Video reklama (W34): klip oldidan pre-roll — server qarori (`POST|GET /videos/:id/play` → `ad`), chastota
 * (`video_ad_every_n_views`), premium / `all_free_mode` / `ads_enabled=false` — reklama yo'q, ko'rsatish idempotent,
 * yakun/skip hodisalari (`POST /ads/events`), admin video kreativ validatsiyasi va statistika.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { videoPlaybackSchema } from '@zornavo/shared';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { adminHelpers, bearer } from './admin-helpers';
import { makeTrack, makeUser, setSetting, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Video reklama (pre-roll)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  let free: TestUser;
  let free2: TestUser;
  let premium: TestUser;
  const ids: Record<string, string> = {};

  const readyAsset = (usage: 'video' | 'ad_creative', durationMs: number) =>
    prisma.mediaAsset.create({
      data: {
        kind: 'video_original',
        usage,
        status: 'ready',
        bucket: 'orig',
        storageKey: `orig/${randomUUID()}.mp4`,
        durationMs,
        metadata: { hlsMaster: `hls/v/${randomUUID()}/v1/master.m3u8` },
      },
    });

  const play = async (u: TestUser, videoId = ids.video, method: 'POST' | 'GET' = 'POST') => {
    const r = await http({ method, url: `/videos/${videoId}/play`, headers: u.headers });
    expect([r.statusCode, r.json().code]).toEqual([200, undefined]);
    return videoPlaybackSchema.parse(r.json());
  };
  const impression = (u: TestUser, token: string, payload: Record<string, unknown> = {}) =>
    http({
      method: 'POST',
      url: '/ads/impressions',
      headers: u.headers,
      payload: { token, ...payload },
    });
  const event = (u: TestUser, token: string, ev: string, viewedMs?: number) =>
    http({
      method: 'POST',
      url: '/ads/events',
      headers: u.headers,
      payload: { token, event: ev, ...(viewedMs !== undefined ? { viewedMs } : {}) },
    });
  /** Navbatdagi reklamagacha ijro (chastota 2: har ikkinchi ijroda). */
  const playUntilAd = async (u: TestUser) => {
    for (let i = 0; i < 5; i++) {
      const p = await play(u);
      if (p.ad) return p.ad;
    }
    throw new Error('reklama berilmadi');
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await prisma
      .$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('ad_impressions', 2, 1)`)
      .catch(() => undefined);
    await prisma
      .$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('ad_clicks', 2, 1)`)
      .catch(() => undefined);
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'welcome_trial_days', 0);
    await setSetting(app, 'ads_enabled', true);
    await setSetting(app, 'video_ad_every_n_views', 2);
    await setSetting(app, 'video_ad_skippable_after_sec', 5);
    free = await makeUser(app, { name: 'Free' });
    free2 = await makeUser(app, { name: 'Free2' });
    premium = await makeUser(app, { name: 'Prem', premium: true });

    const artist = await prisma.artist.create({ data: { slug: 'ad-artist', name: 'Ad Artist' } });
    const trackId = await makeTrack(app, { artistId: artist.id, slug: 'ad-track' });
    const asset = await readyAsset('video', 200_000);
    const video = await prisma.video.create({
      data: {
        slug: 'ad-clip',
        title: 'Ad Clip',
        source: 'upload',
        originalAssetId: asset.id,
        trackId,
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
        artists: { create: { artistId: artist.id } },
      },
    });
    const yt = await prisma.video.create({
      data: {
        slug: 'ad-yt',
        title: 'YT Clip',
        source: 'youtube',
        youtubeVideoId: 'dQw4w9WgXcQ',
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
      },
    });
    ids.video = video.id;
    ids.yt = yt.id;

    const camp = await prisma.adCampaign.create({
      data: { name: 'Pre-roll', status: 'active', priority: 1 },
    });
    const adAsset = await readyAsset('ad_creative', 15_000);
    const cr = await prisma.adCreative.create({
      data: {
        campaignId: camp.id,
        format: 'video',
        placements: ['video_preroll'],
        status: 'approved',
        name: 'Spot 15s',
        title: 'Uzum',
        clickUrl: 'https://example.uz/ad',
        assetId: adAsset.id,
        skippableAfterMs: 10_000,
      },
    });
    // Yuqori ustuvorlikli, lekin HLS'i tayyor bo'lmagan / audio kreativlar pre-roll sifatida berilmaydi.
    const hi = await prisma.adCampaign.create({
      data: { name: 'Not ready', status: 'active', priority: 50 },
    });
    const processing = await prisma.mediaAsset.create({
      data: {
        kind: 'video_original',
        usage: 'ad_creative',
        status: 'processing',
        bucket: 'up',
        storageKey: `up/${randomUUID()}.mp4`,
      },
    });
    await prisma.adCreative.create({
      data: {
        campaignId: hi.id,
        format: 'video',
        placements: ['video_preroll'],
        status: 'approved',
        name: 'Processing',
        assetId: processing.id,
      },
    });
    await prisma.adCreative.create({
      data: {
        campaignId: hi.id,
        format: 'audio',
        placements: ['between_tracks'],
        status: 'approved',
        name: 'Audio',
        durationMs: 15_000,
      },
    });
    Object.assign(ids, { campaign: camp.id, creative: cr.id });
  });

  after(async () => {
    await app.close();
  });

  it("bepul: har N-ijroda reklama (POST va eski GET), reklama ko'rsatilguncha navbatda; YouTube — reklamasiz", async () => {
    const p1 = await play(free);
    expect(p1).toMatchObject({ kind: 'hls', adFree: false, ad: null });
    // YouTube embed — hech qachon (hisoblagichga ham kirmaydi)
    expect((await play(free, ids.yt)).ad).toBeNull();
    const p2 = await play(free, ids.video, 'GET');
    expect(p2.ad).toMatchObject({
      creativeId: ids.creative,
      campaignId: ids.campaign,
      format: 'video',
      placement: 'video_preroll',
      title: 'Uzum',
      clickUrl: 'https://example.uz/ad',
      durationMs: 15_000,
      skippableAfterMs: 5_000, // kreativ 10 s so'ragan, platforma chegarasi 5 s
    });
    const media = new URL(p2.ad!.mediaUrl!);
    expect(media.pathname).toMatch(/\/master\.m3u8$/);
    expect(media.searchParams.get('sig')).toBeTruthy();
    // Ko'rsatilmagan reklama keyingi ijroda ham beriladi
    const p3 = await play(free);
    expect(p3.ad?.creativeId).toBe(ids.creative);

    // Ko'rsatish (reklama boshlandi) — token bo'yicha idempotent; hisoblagich nolga qaytadi
    expect((await impression(free, p3.ad!.token)).json()).toEqual({ recorded: true });
    expect((await impression(free, p3.ad!.token)).json()).toEqual({ recorded: false });
    expect(
      await prisma.adImpression.count({ where: { userId: free.id, placement: 'video_preroll' } }),
    ).toBe(1);
    expect((await play(free)).ad).toBeNull();
    expect((await play(free)).ad).not.toBeNull();
    expect((await http({ method: 'POST', url: `/videos/${ids.video}/play` })).statusCode).toBe(401);
  });

  it("premium — hech qachon; all_free_mode, ads_enabled=false, video_ad_every_n_views=0 — reklama yo'q", async () => {
    for (let i = 0; i < 4; i++)
      expect(await play(premium)).toMatchObject({ adFree: true, ad: null });
    await setSetting(app, 'all_free_mode', true);
    for (let i = 0; i < 3; i++) expect(await play(free2)).toMatchObject({ adFree: true, ad: null });
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'ads_enabled', false);
    for (let i = 0; i < 3; i++) expect((await play(free2)).ad).toBeNull();
    await setSetting(app, 'ads_enabled', true);
    await setSetting(app, 'video_ad_every_n_views', 0);
    for (let i = 0; i < 3; i++) expect((await play(free2)).ad).toBeNull();
    // Hech biri hisoblagichni oshirmagan: chastota 1 bo'lsa ham reklama birinchi ijroda
    await setSetting(app, 'video_ad_every_n_views', 1);
    expect((await play(premium)).ad).toBeNull();
    expect((await play(free2)).ad).not.toBeNull();
    await setSetting(app, 'video_ad_every_n_views', 2);
    expect(await prisma.adImpression.count({ where: { userId: premium.id } })).toBe(0);
  });

  it('yakun/skip hodisalari: boshlanmagan — 409, erta skip — 409, bir marta yoziladi; begona token — 404; bosish', async () => {
    const ad = await playUntilAd(free2);
    expect((await event(free2, ad.token, 'complete')).json().code).toBe('AD_NOT_STARTED');
    expect((await impression(free2, ad.token)).json()).toEqual({ recorded: true });
    const early = await event(free2, ad.token, 'skip', 500);
    expect([early.statusCode, early.json().code]).toEqual([409, 'AD_NOT_SKIPPABLE']);
    expect((await event(free, ad.token, 'complete')).json().code).toBe('AD_TOKEN_INVALID');
    expect((await event(free2, ad.token, 'finish')).statusCode).toBe(400);
    const done = await event(free2, ad.token, 'complete', 15_000);
    expect([done.statusCode, done.json()]).toEqual([200, { recorded: true }]);
    expect((await event(free2, ad.token, 'complete', 15_000)).json()).toEqual({ recorded: false });
    const row = await prisma.adImpression.findFirstOrThrow({
      where: { userId: free2.id, placement: 'video_preroll' },
    });
    expect(row).toMatchObject({
      completed: true,
      skipped: false,
      viewedMs: 15_000,
      creativeId: ids.creative,
    });
    const click = await http({
      method: 'POST',
      url: '/ads/clicks',
      headers: free2.headers,
      payload: { token: ad.token },
    });
    expect(click.json()).toEqual({ recorded: true, clickUrl: 'https://example.uz/ad' });

    // Darhol o'tkazib yuboriladigan (chegara 0 s) reklama — skip qabul qilinadi
    await setSetting(app, 'video_ad_skippable_after_sec', 0);
    const ad2 = await playUntilAd(free2);
    expect(ad2.skippableAfterMs).toBe(0);
    await impression(free2, ad2.token);
    expect((await event(free2, ad2.token, 'skip', 1200)).json()).toEqual({ recorded: true });
    expect(
      await prisma.adImpression.count({
        where: { userId: free2.id, skipped: true, viewedMs: 1200 },
      }),
    ).toBe(1);
    await setSetting(app, 'video_ad_skippable_after_sec', 5);
  });

  it("admin: video kreativ — joylashuv, fayl turi/hajmi, HLS tayyor bo'lmaguncha tasdiqlanmaydi; statistika (yakun/skip)", async () => {
    const ads = await h.makeAdmin('+998903400001', 'ads.manage');
    const other = await h.makeAdmin('+998903400002', 'dashboard.view');
    const camp = await prisma.adCampaign.create({ data: { name: 'Admin video', status: 'draft' } });
    const post = (payload: Record<string, unknown>) =>
      http({
        method: 'POST',
        url: `/admin/ads/${camp.id}/creatives`,
        headers: bearer(ads.at),
        payload,
      });
    expect(
      (await post({ name: 'Vid', format: 'video', placements: ['home_banner'] })).statusCode,
    ).toBe(400);
    expect(
      (await post({ name: 'Vid', format: 'video', placements: ['video_preroll', 'on_skip'] }))
        .statusCode,
    ).toBe(400);
    expect(
      (await post({ name: 'Ban', format: 'banner', placements: ['video_preroll'] })).statusCode,
    ).toBe(400);

    await setSetting(app, 'video_ad_max_upload_mb', 1);
    const upload = (payload: Record<string, unknown>) =>
      http({
        method: 'POST',
        url: '/admin/ads/creatives/upload',
        headers: bearer(ads.at),
        payload,
      });
    const big = await upload({
      filename: 'spot.mp4',
      contentType: 'video/mp4',
      sizeBytes: 2 * 1024 * 1024,
    });
    expect([big.statusCode, big.json().code]).toEqual([400, 'CREATIVE_VIDEO_TOO_LARGE']);
    expect(
      (
        await upload({ filename: 'spot.mov', contentType: 'video/quicktime', sizeBytes: 1000 })
      ).json().code,
    ).toBe('UNSUPPORTED_CONTENT_TYPE');
    const ticket = await upload({
      filename: 'spot.mp4',
      contentType: 'video/mp4',
      sizeBytes: 500_000,
    });
    expect(ticket.statusCode).toBe(201);
    const videoAsset = ticket.json().assetId as string;
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: videoAsset } })).kind).toBe(
      'video_original',
    );
    const imgR = await upload({ filename: 'b.png', contentType: 'image/png', sizeBytes: 1000 });
    expect([imgR.statusCode, imgR.json().code]).toEqual([201, undefined]);
    const img = imgR.json().assetId as string;
    const wrong = await post({
      name: 'Vid',
      format: 'video',
      placements: ['video_preroll'],
      assetId: img,
    });
    expect([wrong.statusCode, wrong.json().code, wrong.json().details]).toEqual([
      400,
      'ASSET_INVALID',
      undefined,
    ]);

    await prisma.mediaAsset.update({ where: { id: videoAsset }, data: { status: 'uploaded' } });
    const notReady = await post({
      name: 'Spot',
      format: 'video',
      placements: ['video_preroll'],
      assetId: videoAsset,
      status: 'approved',
      clickUrl: 'https://example.uz',
    });
    expect([notReady.statusCode, notReady.json().code]).toEqual([409, 'CREATIVE_VIDEO_NOT_READY']);
    const cr = await post({
      name: 'Spot',
      format: 'video',
      placements: ['video_preroll'],
      assetId: videoAsset,
      status: 'in_review',
      clickUrl: 'https://example.uz',
      skippableAfterMs: 5000,
    });
    expect(cr.statusCode).toBe(201);
    expect(cr.json()).toMatchObject({
      format: 'video',
      status: 'in_review',
      assetStatus: 'uploaded',
      assetError: null,
    });
    // Worker: HLS tayyor
    await prisma.mediaAsset.update({
      where: { id: videoAsset },
      data: { status: 'ready', metadata: { hlsMaster: `hls/v/${videoAsset}/v1/master.m3u8` } },
    });
    const approve = await http({
      method: 'PATCH',
      url: `/admin/ads/creatives/${cr.json().id}`,
      headers: bearer(ads.at),
      payload: { status: 'approved' },
    });
    expect(approve.json()).toMatchObject({ status: 'approved', assetStatus: 'ready' });
    // Rad etish (moderatsiya) va worker xatosi kodi ko'rinadi
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/ads/creatives/${cr.json().id}`,
          headers: bearer(ads.at),
          payload: { status: 'rejected' },
        })
      ).json().status,
    ).toBe('rejected');
    const failed = await prisma.mediaAsset.create({
      data: {
        kind: 'video_original',
        usage: 'ad_creative',
        status: 'failed',
        errorMessage: 'AD_VIDEO_TOO_LONG: 200 s',
        bucket: 'up',
        storageKey: `up/${randomUUID()}.mp4`,
      },
    });
    const fc = await post({
      name: 'Long',
      format: 'video',
      placements: ['video_preroll'],
      assetId: failed.id,
    });
    expect(fc.json()).toMatchObject({ assetStatus: 'failed', assetError: 'AD_VIDEO_TOO_LONG' });
    await setSetting(app, 'video_ad_max_upload_mb', 100);

    // Statistika: oldingi testlardagi pre-roll ko'rsatishlari (yakunlangan + o'tkazib yuborilgan)
    const st = await http({
      method: 'GET',
      url: `/admin/ads/${ids.campaign}/stats?days=7`,
      headers: bearer(ads.at),
    });
    expect(st.statusCode).toBe(200);
    const s = st.json();
    expect(s.impressions).toBeGreaterThanOrEqual(3);
    expect(s).toMatchObject({ completed: 1, skipped: 1, clicks: 1 });
    expect(s.completionRate).toBeCloseTo(1 / s.impressions);
    expect(s.byCreative[0]).toMatchObject({
      creativeId: ids.creative,
      format: 'video',
      completed: 1,
      skipped: 1,
    });
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/ads/${ids.campaign}/stats`,
          headers: bearer(other.at),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/ads/${camp.id}/creatives`,
          headers: free.headers,
          payload: { name: 'X', format: 'video', placements: ['video_preroll'] },
        })
      ).statusCode,
    ).toBe(403);
  });
});
