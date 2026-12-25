import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  makeCatalog,
  makeUser,
  setSetting,
  type CatalogFixture,
  type TestUser,
} from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Reklama berish', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let cat: CatalogFixture;
  let free: TestUser;
  let ru: TestUser;
  let premium: TestUser;
  let bannerCreative: string;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cat = await makeCatalog(app, 2);
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'welcome_trial_days', 0); // bepul tarif sinovi — xush kelibsiz Premium sinovisiz
    await setSetting(app, 'ads_enabled', true);
    await setSetting(app, 'ad_frequency_tracks', 2);
    free = await makeUser(app, { name: 'Free' });
    ru = await makeUser(app, { name: 'Ru' });
    await prisma.user.update({ where: { id: ru.id }, data: { locale: 'ru' } });
    premium = await makeUser(app, { name: 'Prem', premium: true });

    const camp = await prisma.adCampaign.create({
      data: {
        name: 'Uz banner',
        status: 'active',
        targeting: { locales: ['uz-Latn'] },
        frequencyCap: { perUserPerDay: 2 },
        priority: 1,
      },
    });
    const banner = await prisma.adCreative.create({
      data: {
        campaignId: camp.id,
        format: 'banner',
        placements: ['home_banner'],
        status: 'approved',
        name: 'B',
        title: 'Salom',
        clickUrl: 'https://example.uz/promo',
      },
    });
    bannerCreative = banner.id;
    // tasdiqlanmagan va muddati o'tgan kampaniyalar berilmaydi
    await prisma.adCreative.create({
      data: {
        campaignId: camp.id,
        format: 'banner',
        placements: ['home_banner'],
        status: 'in_review',
        name: 'Draft',
      },
    });
    const ended = await prisma.adCampaign.create({
      data: { name: 'Old', status: 'active', endsAt: new Date(Date.now() - 1000), priority: 99 },
    });
    await prisma.adCreative.create({
      data: {
        campaignId: ended.id,
        format: 'banner',
        placements: ['home_banner'],
        status: 'approved',
        name: 'Old',
      },
    });
    const audio = await prisma.adCampaign.create({ data: { name: 'Audio', status: 'active' } });
    await prisma.adCreative.create({
      data: {
        campaignId: audio.id,
        format: 'audio',
        placements: ['on_skip', 'between_tracks'],
        status: 'approved',
        name: 'A',
        durationMs: 15000,
      },
    });
  });

  after(async () => {
    await app.close();
  });

  const next = (u: TestUser, placement: string) =>
    http({ method: 'GET', url: `/ads/next?placement=${placement}`, headers: u.headers });

  it("premium va o'chirilgan reklama — yo'q", async () => {
    expect((await next(premium, 'banner')).json()).toEqual({ ad: null, reason: 'premium' });
    await setSetting(app, 'ads_enabled', false);
    expect((await next(free, 'banner')).json()).toEqual({ ad: null, reason: 'ads_disabled' });
    await setSetting(app, 'ads_enabled', true);
    await setSetting(app, 'all_free_mode', true);
    expect((await next(free, 'banner')).json().reason).toBe('premium');
    await setSetting(app, 'all_free_mode', false);
  });

  it("pleyer huquqlari: adFrequencyTracks sozlamadan, premium/o'chirilgan reklamada null", async () => {
    const ent = (u: TestUser) =>
      http({ method: 'GET', url: '/player/entitlements', headers: u.headers }).then((r) =>
        r.json(),
      );
    expect(await ent(free)).toMatchObject({ adsEnabled: true, adFrequencyTracks: 2 });
    expect(await ent(premium)).toMatchObject({ adsEnabled: false, adFrequencyTracks: null });
    await setSetting(app, 'ad_frequency_tracks', 5);
    expect((await ent(free)).adFrequencyTracks).toBe(5);
    await setSetting(app, 'ad_frequency_tracks', 2);
    await setSetting(app, 'ads_enabled', false);
    expect(await ent(free)).toMatchObject({ adsEnabled: false, adFrequencyTracks: null });
    await setSetting(app, 'ads_enabled', true);
  });

  it('auditoriya (til) va validatsiya', async () => {
    const r = (await next(free, 'banner')).json();
    expect(r.ad).toMatchObject({
      creativeId: bannerCreative,
      format: 'banner',
      placement: 'home_banner',
      title: 'Salom',
    });
    expect((await next(ru, 'banner')).json()).toEqual({ ad: null, reason: 'no_fill' });
    expect((await next(free, 'video')).statusCode).toBe(400);
    expect((await http({ method: 'GET', url: '/ads/next?placement=banner' })).statusCode).toBe(401);
  });

  it("ko'rsatish va bosish: dedupe, begona token, chastota cheklovi", async () => {
    const ad = (await next(free, 'banner')).json().ad;
    const imp = await http({
      method: 'POST',
      url: '/ads/impressions',
      headers: free.headers,
      payload: { token: ad.token, viewedMs: 3000 },
    });
    expect(imp.json()).toEqual({ recorded: true });
    expect(
      (
        await http({
          method: 'POST',
          url: '/ads/impressions',
          headers: free.headers,
          payload: { token: ad.token },
        })
      ).json(),
    ).toEqual({ recorded: false });
    expect(
      (
        await http({
          method: 'POST',
          url: '/ads/impressions',
          headers: ru.headers,
          payload: { token: ad.token },
        })
      ).json().code,
    ).toBe('AD_TOKEN_INVALID');
    const click = (
      await http({
        method: 'POST',
        url: '/ads/clicks',
        headers: free.headers,
        payload: { token: ad.token },
      })
    ).json();
    expect(click).toEqual({ recorded: true, clickUrl: 'https://example.uz/promo' });
    expect(
      (
        await http({
          method: 'POST',
          url: '/ads/clicks',
          headers: free.headers,
          payload: { token: ad.token },
        })
      ).json().recorded,
    ).toBe(false);
    expect(await prisma.adImpression.count()).toBe(1);
    const clicks = await prisma.adClick.findMany();
    expect(clicks).toHaveLength(1);
    const impRow = await prisma.adImpression.findFirst();
    expect(clicks[0].impressionId).toBe(impRow!.id);

    // perUserPerDay = 2: ikkinchi ko'rsatishdan keyin boshqa banner yo'q
    const ad2 = (await next(free, 'banner')).json().ad;
    await http({
      method: 'POST',
      url: '/ads/impressions',
      headers: free.headers,
      payload: { token: ad2.token },
    });
    expect((await next(free, 'banner')).json()).toEqual({ ad: null, reason: 'no_fill' });
  });

  it("audio reklama: ad_frequency_tracks trekdan keyin, ko'rsatilgach hisoblagich nolga", async () => {
    expect((await next(free, 'audio_skip')).json().reason).toBe('frequency');
    await http({ method: 'GET', url: `/tracks/${cat.trackIds[0]}/stream`, headers: free.headers });
    await http({ method: 'GET', url: `/tracks/${cat.trackIds[1]}/stream`, headers: free.headers });
    const ad = (await next(free, 'audio_skip')).json().ad;
    expect(ad).toMatchObject({ format: 'audio', durationMs: 15000 });
    expect(['on_skip', 'between_tracks']).toContain(ad.placement);
    await http({
      method: 'POST',
      url: '/ads/impressions',
      headers: free.headers,
      payload: { token: ad.token, completed: true },
    });
    expect((await next(free, 'audio_skip')).json().reason).toBe('frequency');
  });
});
