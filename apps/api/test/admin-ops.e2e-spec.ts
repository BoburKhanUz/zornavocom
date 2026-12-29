/**
 * Admin operatsiyalari (e2e): moliya (panel, to'lovlar, qaytarish, tariflar, promo, hamma bepul), reklama,
 * push kampaniyalar, tizim (holat, navbatlar, bayroqlar + GET /flags, ilova versiyasi), analitika,
 * xavfsizlik (/admin/me, adminlar, rollar, IP ro'yxati + cheklov, audit qidiruv/CSV). Ruxsat va validatsiya rad etishlari.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ProviderRegistry } from '../src/billing/providers/provider.registry';
import { QueueRegistry } from '../src/admin/ops/queue-registry';
import { JOBS } from '@zornavo/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Admin operatsiyalari', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  let sa: TestAdmin; // super admin
  let sa2: TestAdmin; // ikkinchi super admin (to'rt ko'z tasdiqlovchi)
  let finance: TestAdmin;
  let viewer: TestAdmin; // faqat dashboard.view
  let user: { userId: string; at: string };
  let paymentId = '';

  const approveAs = async (a: TestAdmin, id: string, remoteAddress?: string) => {
    await h.stepUp(a);
    return http({
      method: 'POST',
      url: `/admin/approval-requests/${id}/approve`,
      headers: bearer(a.at),
      payload: {},
      ...(remoteAddress ? { remoteAddress } : {}),
    });
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await prisma.$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('play_events', 2, 1)`);
    await prisma
      .$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('ad_impressions', 2, 1)`)
      .catch(() => undefined);
    await prisma
      .$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('ad_clicks', 2, 1)`)
      .catch(() => undefined);
    sa = await h.makeAdmin('+998903200001', '*');
    sa2 = await h.makeAdmin('+998903200002', '*');
    finance = await h.makeAdmin('+998903200003', 'billing.read', 'billing.refund', 'plans.manage');
    viewer = await h.makeAdmin('+998903200004', 'dashboard.view');
    user = await h.makeUser('+998903200005');

    const plan = await prisma.plan.create({
      data: {
        code: 'individual',
        nameI18n: { 'uz-Latn': 'Individual' },
        features: {},
        prices: { create: [{ period: 'month', amountMinor: 2_500_000n }] },
      },
    });
    const price = await prisma.planPrice.findFirstOrThrow({ where: { planId: plan.id } });
    const sub = await prisma.subscription.create({
      data: {
        userId: user.userId,
        planId: plan.id,
        planPriceId: price.id,
        provider: 'click',
        status: 'active',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400_000),
      } as never,
    });
    const pay = await prisma.payment.create({
      data: {
        userId: user.userId,
        subscriptionId: sub.id,
        purpose: 'subscription',
        provider: 'click',
        amountMinor: 2_500_000n,
        orderRef: `ord-${Date.now()}`,
        status: 'succeeded',
        paidAt: new Date(),
        providerTransactionId: 'click-tx-1',
      } as never,
    });
    paymentId = pay.id;
  });

  after(async () => {
    await app?.close();
  });

  // ---------------------------------------------------------------- moliya

  it("moliya: panel, to'lovlar ro'yxati; ruxsatsiz 403", async () => {
    const ov = await http({
      method: 'GET',
      url: '/admin/finance/overview?days=30',
      headers: bearer(finance.at),
    });
    expect(ov.statusCode).toBe(200);
    expect(ov.json()).toMatchObject({
      currency: 'UZS',
      revenueMinor: '2500000',
      activeSubscriptions: 1,
      mrrMinor: '2500000',
    });
    expect(
      (await http({ method: 'GET', url: '/admin/finance/overview', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/finance/overview', headers: bearer(user.at) }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/finance/overview?days=2',
          headers: bearer(finance.at),
        })
      ).statusCode,
    ).toBe(400);

    const tx = await http({
      method: 'GET',
      url: '/admin/transactions?status=succeeded',
      headers: bearer(finance.at),
    });
    expect(tx.statusCode).toBe(200);
    expect(tx.json()).toHaveLength(1);
    expect(tx.json()[0]).toMatchObject({
      provider: 'click',
      plan: 'individual',
      amountUzs: 25000,
      status: 'succeeded',
    });
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/transactions?limit=10000',
          headers: bearer(finance.at),
        })
      ).statusCode,
    ).toBe(400);
  });

  it("qaytarish: step-up, W6 BillingRefundService orqali; API'siz provayder — 400 REFUND_UNSUPPORTED, adapter bilan — qisman", async () => {
    const url = `/admin/payments/${paymentId}/refund`;
    const registry = app.get(ProviderRegistry);
    const click = registry.get('click')!;
    await h.expireStepUp(finance);
    expect(
      (
        await http({
          method: 'POST',
          url,
          headers: bearer(finance.at),
          payload: { reason: 'test' },
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    await h.stepUp(finance);
    registry.override('click', { ...click, refund: undefined } as typeof click);
    const nc = await http({
      method: 'POST',
      url,
      headers: bearer(finance.at),
      payload: { reason: "mijoz so'rovi" },
    });
    expect(nc.statusCode).toBe(400);
    expect(nc.json().code).toBe('REFUND_UNSUPPORTED');
    expect(await prisma.refund.count()).toBe(0);
    expect(
      (
        await http({
          method: 'POST',
          url,
          headers: bearer(finance.at),
          payload: { reason: 'xato summa', amountMinor: '99999999' },
        })
      ).json().code,
    ).toBe('REFUND_AMOUNT_INVALID');

    registry.override('click', {
      ...click,
      refund: async () => ({ status: 'succeeded' as const, providerRefundId: 'rf-1', raw: {} }),
    } as typeof click);
    try {
      const ok = await http({
        method: 'POST',
        url,
        headers: bearer(finance.at),
        payload: { reason: 'qisman', amountMinor: '500000' },
      });
      expect(ok.statusCode).toBe(201);
      expect(ok.json()).toMatchObject({
        status: 'succeeded',
        amountMinor: '500000',
        providerRefundId: 'rf-1',
      });
      const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      expect(p.status).toBe('partially_refunded');
      expect(p.refundedMinor).toBe(500_000n);
      expect(
        await prisma.auditLog.count({ where: { action: 'billing.refund', entityId: paymentId } }),
      ).toBe(1);
    } finally {
      registry.override('click', click);
    }
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/payments/${paymentId}/refund`,
          headers: bearer(viewer.at),
          payload: { reason: 'x' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('tariflar va promo-kodlar: CRUD, narx versiyalanadi, validatsiya', async () => {
    await h.stepUp(finance);
    const list = await http({ method: 'GET', url: '/admin/plans', headers: bearer(finance.at) });
    expect(list.json()).toEqual([
      expect.objectContaining({
        code: 'individual',
        prices: [{ period: 'month', amountUzs: 25000 }],
      }),
    ]);
    const up = await http({
      method: 'PATCH',
      url: '/admin/plans/individual',
      headers: bearer(finance.at),
      payload: { prices: [{ period: 'month', amountUzs: 29000 }], trialDays: 7 },
    });
    expect(up.statusCode).toBe(200);
    expect(up.json()).toMatchObject({
      trialDays: 7,
      prices: [{ period: 'month', amountUzs: 29000 }],
    });
    // Eski narx yopildi — mavjud obuna eski narxda.
    expect(await prisma.planPrice.count({ where: { isActive: false } })).toBe(1);
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/admin/plans/nope',
          headers: bearer(finance.at),
          payload: { active: false },
        })
      ).statusCode,
    ).toBe(404);
    const created = await http({
      method: 'POST',
      url: '/admin/plans',
      headers: bearer(finance.at),
      payload: {
        code: 'duo',
        name: { 'uz-Latn': 'Duo', 'uz-Cyrl': 'Дуо', ru: 'Дуо', en: 'Duo' },
        maxMembers: 2,
        trialDays: 0,
        prices: [{ period: 'month', amountUzs: 39000 }],
        active: true,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/plans',
          headers: bearer(finance.at),
          payload: { code: 'bad' },
        })
      ).statusCode,
    ).toBe(400);

    const promo = {
      code: 'YANGI2027',
      discountPercent: 50,
      plans: ['individual'],
      maxRedemptions: 100,
      expiresAt: null,
      active: true,
    };
    const pc = await http({
      method: 'POST',
      url: '/admin/promoCodes',
      headers: bearer(finance.at),
      payload: promo,
    });
    expect(pc.statusCode).toBe(201);
    expect(pc.json()).toMatchObject({
      code: 'YANGI2027',
      discountPercent: 50,
      plans: ['individual'],
      redemptions: 0,
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/promoCodes',
          headers: bearer(finance.at),
          payload: promo,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/promoCodes',
          headers: bearer(finance.at),
          payload: { ...promo, code: 'x' },
        })
      ).statusCode,
    ).toBe(400);
    const pu = await http({
      method: 'PATCH',
      url: '/admin/promoCodes/YANGI2027',
      headers: bearer(finance.at),
      payload: { active: false },
    });
    expect(pu.json().active).toBe(false);
    expect(
      (
        await http({
          method: 'DELETE',
          url: '/admin/promoCodes/YANGI2027',
          headers: bearer(finance.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await http({ method: 'GET', url: '/admin/promoCodes', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
  });

  it("hamma bepul: to'rt ko'z (so'rov → boshqa admin tasdig'i)", async () => {
    // finance'da settings.manage yo'q → 403
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/finance/all-free',
          headers: bearer(finance.at),
          payload: { enabled: false },
        })
      ).statusCode,
    ).toBe(403);
    await h.stepUp(sa);
    const r = await http({
      method: 'POST',
      url: '/admin/finance/all-free',
      headers: bearer(sa.at),
      payload: { enabled: false, reason: 'ishga tushirish' },
    });
    expect(r.statusCode).toBe(202);
    const id = r.json().approvalRequest.id;
    expect((await approveAs(sa, id)).json().code).toBe('FOUR_EYES_SELF');
    expect((await approveAs(sa2, id)).statusCode).toBe(200);
    const s = await prisma.setting.findUnique({ where: { key: 'all_free_mode' } });
    expect(s?.value).toBe(false);
  });

  // ---------------------------------------------------------------- reklama

  it('reklama: reklama beruvchi, kampaniya, kreativ, faollashtirish, statistika', async () => {
    const ads = await h.makeAdmin('+998903200006', 'ads.manage');
    const adv = await http({
      method: 'POST',
      url: '/admin/advertisers',
      headers: bearer(ads.at),
      payload: { name: 'Uzum Market', taxId: '123456789', contactEmail: 'ads@example.uz' },
    });
    expect(adv.statusCode).toBe(201);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/advertisers',
          headers: bearer(ads.at),
          payload: { name: 'X', contactEmail: 'bad' },
        })
      ).statusCode,
    ).toBe(400);
    const starts = new Date(Date.now() - 86400_000).toISOString();
    const ends = new Date(Date.now() + 10 * 86400_000).toISOString();
    const body = {
      name: 'Yangi yil',
      advertiserId: adv.json().id,
      type: 'audio',
      status: 'draft',
      startsAt: starts,
      endsAt: ends,
      targeting: {
        languages: ['uz-Latn'],
        cities: ['Toshkent'],
        ageMin: 18,
        ageMax: 35,
        devices: ['android'],
        plans: ['free'],
      },
      frequencyEveryNTracks: 4,
      dailyCap: 10000,
      perUserDailyCap: 5,
      clickUrl: 'https://uzum.uz',
      budgetUzs: 1_000_000,
      priority: 1,
    };
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/ads',
          headers: bearer(ads.at),
          payload: { ...body, endsAt: starts },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/ads',
          headers: bearer(ads.at),
          payload: { ...body, clickUrl: 'javascript:alert(1)' },
        })
      ).statusCode,
    ).toBe(400);
    const c = await http({
      method: 'POST',
      url: '/admin/ads',
      headers: bearer(ads.at),
      payload: body,
    });
    expect(c.statusCode).toBe(201);
    const campaignId = c.json().id;
    expect(c.json()).toMatchObject({
      advertiser: 'Uzum Market',
      type: 'audio',
      status: 'draft',
      frequencyEveryNTracks: 4,
    });

    // Tasdiqlangan kreativsiz faollashtirib bo'lmaydi.
    const act = await http({
      method: 'PATCH',
      url: `/admin/ads/${campaignId}`,
      headers: bearer(ads.at),
      payload: { status: 'active' },
    });
    expect(act.statusCode).toBe(409);
    expect(act.json().code).toBe('NO_APPROVED_CREATIVE');
    // Faylsiz kreativni tasdiqlab bo'lmaydi (W26): avval fayl yuklanadi (presigned) va storage'da tasdiqlanadi.
    const noFile = await http({
      method: 'POST',
      url: `/admin/ads/${campaignId}/creatives`,
      headers: bearer(ads.at),
      payload: {
        name: 'Audio 15s',
        format: 'audio',
        placements: ['between_tracks'],
        durationMs: 15000,
        status: 'approved',
      },
    });
    expect(noFile.statusCode).toBe(409);
    expect(noFile.json().code).toBe('CREATIVE_ASSET_REQUIRED');
    const ticket = await http({
      method: 'POST',
      url: '/admin/ads/creatives/upload',
      headers: bearer(ads.at),
      payload: { filename: 'spot.mp3', contentType: 'audio/mpeg', sizeBytes: 2048 },
    });
    expect(ticket.statusCode).toBe(201);
    const assetId = ticket.json().assetId as string;
    const pendingFile = await http({
      method: 'POST',
      url: `/admin/ads/${campaignId}/creatives`,
      headers: bearer(ads.at),
      payload: {
        name: 'Audio 15s',
        format: 'audio',
        placements: ['between_tracks'],
        durationMs: 15000,
        assetId,
        status: 'approved',
      },
    });
    expect(pendingFile.json().code).toBe('CREATIVE_ASSET_REQUIRED');
    await prisma.mediaAsset.update({ where: { id: assetId }, data: { status: 'uploaded' } });
    const cr = await http({
      method: 'POST',
      url: `/admin/ads/${campaignId}/creatives`,
      headers: bearer(ads.at),
      payload: {
        name: 'Audio 15s',
        format: 'audio',
        placements: ['between_tracks'],
        durationMs: 15000,
        assetId,
        status: 'approved',
      },
    });
    expect(cr.statusCode).toBe(201);
    // Qoralama kreativ faylsiz yaratiladi, lekin faylsiz tasdiqlab bo'lmaydi; o'chirish (arxiv) ishlaydi.
    const draft = await http({
      method: 'POST',
      url: `/admin/ads/${campaignId}/creatives`,
      headers: bearer(ads.at),
      payload: { name: 'Banner draft', format: 'banner', placements: ['home_banner'] },
    });
    expect(draft.statusCode).toBe(201);
    const approveDraft = await http({
      method: 'PATCH',
      url: `/admin/ads/creatives/${draft.json().id}`,
      headers: bearer(ads.at),
      payload: { status: 'approved' },
    });
    expect(approveDraft.json().code).toBe('CREATIVE_ASSET_REQUIRED');
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/ads/creatives/${cr.json().id}`,
          headers: bearer(ads.at),
          payload: { assetId: null },
        })
      ).json().code,
    ).toBe('CREATIVE_ASSET_REQUIRED');
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/admin/ads/creatives/${draft.json().id}`,
          headers: bearer(ads.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/admin/ads/creatives/${draft.json().id}`,
          headers: bearer(ads.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/ads/${campaignId}/creatives`,
          headers: bearer(ads.at),
        })
      )
        .json()
        .map((c: { id: string }) => c.id),
    ).toEqual([cr.json().id]);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/ads/${campaignId}/creatives`,
          headers: bearer(ads.at),
          payload: { name: 'X', format: 'audio', placements: [] },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/ads/${campaignId}/creatives`,
          headers: bearer(ads.at),
          payload: {
            name: 'X1',
            format: 'banner',
            placements: ['home_banner'],
            assetId: '00000000-0000-7000-8000-000000000000',
          },
        })
      ).json().code,
    ).toBe('ASSET_INVALID');
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/ads/${campaignId}`,
          headers: bearer(ads.at),
          payload: { status: 'active' },
        })
      ).json().status,
    ).toBe('active');

    const now = new Date();
    await prisma.$executeRaw`INSERT INTO ad_impressions (id, occurred_at, creative_id, campaign_id, user_id, placement, completed) VALUES
      (uuidv7(), ${now}, ${cr.json().id}::uuid, ${campaignId}::uuid, ${user.userId}::uuid, 'between_tracks', true),
      (uuidv7(), ${now}, ${cr.json().id}::uuid, ${campaignId}::uuid, ${user.userId}::uuid, 'between_tracks', false)`;
    await prisma.$executeRaw`INSERT INTO ad_clicks (id, occurred_at, creative_id, campaign_id, user_id) VALUES (uuidv7(), ${now}, ${cr.json().id}::uuid, ${campaignId}::uuid, ${user.userId}::uuid)`;
    const st = await http({
      method: 'GET',
      url: `/admin/ads/${campaignId}/stats?days=7`,
      headers: bearer(ads.at),
    });
    expect(st.json()).toMatchObject({
      impressions: 2,
      clicks: 1,
      completed: 1,
      uniqueUsers: 1,
      ctr: 0.5,
    });
    const list = await http({ method: 'GET', url: '/admin/ads', headers: bearer(ads.at) });
    expect(list.json()[0].stats).toEqual({ impressions: 2, clicks: 1, completed: 1 });
    // Kreativ yuklash — staff + ad_creative qoidasi; noto'g'ri tur rad etiladi.
    const up = await http({
      method: 'POST',
      url: '/admin/ads/creatives/upload',
      headers: bearer(ads.at),
      payload: { filename: 'x.exe', contentType: 'application/x-msdownload', sizeBytes: 100 },
    });
    expect(up.json().code).toBe('UNSUPPORTED_CONTENT_TYPE');
    // SEC2-N13: umumiy /media/uploads orqali ad_creative — faqat ads.manage ruxsatli xodim
    const creativeUp = {
      usage: 'ad_creative',
      filename: 'banner.png',
      contentType: 'image/png',
      sizeBytes: 1000,
    };
    const noPerm = await http({
      method: 'POST',
      url: '/media/uploads',
      headers: bearer(finance.at),
      payload: creativeUp,
    });
    expect(noPerm.statusCode).toBe(403);
    const withPerm = await http({
      method: 'POST',
      url: '/media/uploads',
      headers: bearer(ads.at),
      payload: creativeUp,
    });
    expect([200, 201]).toContain(withPerm.statusCode);
    expect(
      (await http({ method: 'GET', url: '/admin/ads', headers: bearer(finance.at) })).statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'DELETE', url: `/admin/ads/${campaignId}`, headers: bearer(ads.at) }))
        .statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/ads/${campaignId}/stats`,
          headers: bearer(ads.at),
        })
      ).statusCode,
    ).toBe(404);
  });

  // ---------------------------------------------------------------- push kampaniyalar

  it("push kampaniya: 4 tilda, oldindan ko'rish, rejalashtirish (navbat), bekor qilish", async () => {
    const pusher = await h.makeAdmin('+998903200007', 'notifications.send');
    await prisma.pushToken.create({
      data: { userId: user.userId, provider: 'fcm', token: `tok-${Date.now()}`, locale: 'ru' },
    });
    const pv = await http({
      method: 'POST',
      url: '/admin/push-campaigns/preview',
      headers: bearer(pusher.at),
      payload: { segment: 'all' },
    });
    expect(pv.json()).toMatchObject({
      audienceSize: 1,
      tokens: 1,
      telegram: 0,
      byLocale: { ru: 1 },
      byPlatform: { android: 1 },
    });
    const pv2 = await http({
      method: 'POST',
      url: '/admin/push-campaigns/preview',
      headers: bearer(pusher.at),
      payload: { segment: 'all', locales: ['en'] },
    });
    expect(pv2.json().audienceSize).toBe(0);
    const t = {
      'uz-Latn': 'Yangi albom',
      'uz-Cyrl': 'Янги альбом',
      ru: 'Новый альбом',
      en: 'New album',
    };
    const bad = await http({
      method: 'POST',
      url: '/admin/push-campaigns',
      headers: bearer(pusher.at),
      payload: { name: 'x', title: { ...t, 'uz-Latn': '' }, body: t, audience: { segment: 'all' } },
    });
    expect(bad.statusCode).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/push-campaigns',
          headers: bearer(pusher.at),
          payload: {
            name: 'xx',
            title: t,
            body: t,
            deepLink: 'javascript:x',
            audience: { segment: 'all' },
          },
        })
      ).statusCode,
    ).toBe(400);
    const c = await http({
      method: 'POST',
      url: '/admin/push-campaigns',
      headers: bearer(pusher.at),
      payload: {
        name: 'Albom',
        title: t,
        body: t,
        deepLink: 'zornavo://album/1',
        audience: { segment: 'all' },
      },
    });
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    // Qoralama tahriri: kanallar javobda qaytadi (tahrir oynasi ularni yo'qotmasligi uchun).
    const ed = await http({
      method: 'PATCH',
      url: `/admin/push-campaigns/${id}`,
      headers: bearer(pusher.at),
      payload: { name: 'Albom 2', channels: ['push', 'telegram'] },
    });
    expect(ed.statusCode).toBe(200);
    expect(ed.json()).toMatchObject({ name: 'Albom 2', channels: ['push', 'telegram'] });
    await http({
      method: 'PATCH',
      url: `/admin/push-campaigns/${id}`,
      headers: bearer(pusher.at),
      payload: { channels: ['push'] },
    });
    const sendAt = new Date(Date.now() + 3600_000).toISOString();
    const sc = await http({
      method: 'POST',
      url: `/admin/push-campaigns/${id}/schedule`,
      headers: bearer(pusher.at),
      payload: { sendAt },
    });
    expect(sc.statusCode).toBe(201);
    expect(sc.json()).toMatchObject({ status: 'scheduled', stats: { targeted: 1 } });
    const job = await app.get(QueueRegistry).get('notifications').getJob(`campaign-${id}-start`);
    expect(job?.name).toBe(JOBS.sendCampaign);
    expect(job?.data).toEqual({ campaignId: id });
    expect(await job?.isDelayed()).toBe(true);
    // Qayta rejalashtirish — bitta job.
    await http({
      method: 'POST',
      url: `/admin/push-campaigns/${id}/schedule`,
      headers: bearer(pusher.at),
      payload: { sendAt },
    });
    expect(
      (await app.get(QueueRegistry).get('notifications').getDelayed()).filter(
        (j) => j.id === `campaign-${id}-start`,
      ),
    ).toHaveLength(1);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/push-campaigns/${id}`,
          headers: bearer(pusher.at),
          payload: { name: 'yangi' },
        })
      ).statusCode,
    ).toBe(409);
    const list = await http({
      method: 'GET',
      url: '/admin/pushCampaigns',
      headers: bearer(pusher.at),
    });
    expect(list.json()[0]).toMatchObject({
      title: 'Yangi albom',
      status: 'scheduled',
      segment: 'all',
    });
    const cancel = await http({
      method: 'POST',
      url: `/admin/push-campaigns/${id}/cancel`,
      headers: bearer(pusher.at),
    });
    expect(cancel.json().status).toBe('cancelled');
    expect(
      await app.get(QueueRegistry).get('notifications').getJob(`campaign-${id}-start`),
    ).toBeUndefined();
    expect(
      (await http({ method: 'GET', url: '/admin/pushCampaigns', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
  });

  // ---------------------------------------------------------------- tizim

  it('tizim: holat, navbatlar, failed job retry, SMS, storage; ruxsat', async () => {
    const ops = await h.makeAdmin('+998903200008', 'ops.view', 'ops.manage', 'flags.manage');
    const s = await http({ method: 'GET', url: '/admin/services', headers: bearer(ops.at) });
    expect(s.statusCode).toBe(200);
    const byName = Object.fromEntries(
      s.json().map((x: { name: string; status: string }) => [x.name, x.status]),
    );
    expect(byName).toMatchObject({
      postgres: 'healthy',
      redis: 'healthy',
      meilisearch: 'not_configured',
      storage: 'not_configured',
    });

    const q = app.get(QueueRegistry).get('maintenance');
    const job = await q.add('test-job', { x: 1 }, { attempts: 1 });
    const workerConn = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
    const worker = new Worker(
      'maintenance',
      async () => {
        throw new Error('sinov xatosi');
      },
      { connection: workerConn },
    );
    await new Promise((resolve) => worker.on('failed', resolve));
    await worker.close();
    await workerConn.quit();
    const queues = await http({ method: 'GET', url: '/admin/queues', headers: bearer(ops.at) });
    expect(queues.json().map((x: { name: string }) => x.name)).toContain('royalty');
    const failed = await http({ method: 'GET', url: '/admin/failedJobs', headers: bearer(ops.at) });
    expect(failed.statusCode).toBe(200);
    const mine = failed.json().find((f: { id: string }) => f.id === `maintenance:${job.id}`);
    expect(mine).toMatchObject({
      queue: 'maintenance',
      target: 'test-job',
      error: 'sinov xatosi',
      attempts: 1,
    });
    const r = await http({
      method: 'POST',
      url: `/admin/failedJobs/${encodeURIComponent(mine.id)}/retry`,
      headers: bearer(ops.at),
    });
    expect(r.statusCode).toBe(200);
    expect(await (await q.getJob(job.id!))!.isWaiting()).toBe(true);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/failedJobs/${encodeURIComponent(mine.id)}/retry`,
          headers: bearer(ops.at),
        })
      ).json().code,
    ).toBe('JOB_NOT_FAILED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/failedJobs/nope:1/retry',
          headers: bearer(ops.at),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/failedJobs/maintenance:999999/retry',
          headers: bearer(ops.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/failedJobs/maintenance:${job.id}/retry`,
          headers: bearer(viewer.at),
        })
      ).statusCode,
    ).toBe(403);
    await q.obliterate({ force: true });

    const sms = await http({ method: 'GET', url: '/admin/sms', headers: bearer(ops.at) });
    expect(sms.json().some((x: { provider: string }) => x.provider === 'mock')).toBe(true);
    expect(
      (await http({ method: 'GET', url: '/admin/storage', headers: bearer(ops.at) })).statusCode,
    ).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/admin/services', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
  });

  it('bayroqlar: CRUD + GET /flags (targeting, rollout barqaror)', async () => {
    const ops = await h.makeAdmin('+998903200009', 'ops.view', 'flags.manage');
    const mk = (b: Record<string, unknown>) =>
      http({ method: 'POST', url: '/admin/flags', headers: bearer(ops.at), payload: b });
    const base = { description: '', targeting: {}, public: true };
    // SEC2-N13: public belgisiz (standart) bayroq ochiq GET /flags da ko'rinmaydi
    expect(
      (
        await mk({
          description: '',
          targeting: {},
          key: 'internal_exp',
          enabled: true,
          rolloutPercent: 100,
        })
      ).json().public,
    ).toBe(false);
    expect(
      (await mk({ ...base, key: 'new_player', enabled: true, rolloutPercent: 100 })).statusCode,
    ).toBe(201);
    expect(
      (
        await mk({
          ...base,
          key: 'ios_only',
          enabled: true,
          rolloutPercent: 100,
          targeting: { platforms: ['ios'] },
        })
      ).statusCode,
    ).toBe(201);
    expect((await mk({ ...base, key: 'half', enabled: true, rolloutPercent: 50 })).statusCode).toBe(
      201,
    );
    expect(
      (await mk({ ...base, key: 'off', enabled: false, rolloutPercent: 100 })).statusCode,
    ).toBe(201);
    expect(
      (
        await mk({
          ...base,
          key: 'v2',
          enabled: true,
          rolloutPercent: 100,
          targeting: { minAppVersion: '2.0.0' },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await mk({ ...base, key: 'new_player', enabled: true, rolloutPercent: 1 })).statusCode,
    ).toBe(409);
    expect(
      (await mk({ ...base, key: 'BAD KEY', enabled: true, rolloutPercent: 1 })).statusCode,
    ).toBe(400);
    expect((await mk({ ...base, key: 'pct', enabled: true, rolloutPercent: 101 })).statusCode).toBe(
      400,
    );

    const anon = await http({ method: 'GET', url: '/flags?platform=android&appVersion=1.5.0' });
    expect(anon.statusCode).toBe(200);
    expect(anon.json().flags).toMatchObject({
      new_player: true,
      ios_only: false,
      half: false,
      v2: false,
    });
    // O'chirilgan ochiq bayroq `false` bilan qaytadi (klient standart qiymatga tushmasin — kill switch).
    expect(anon.json().flags.off).toBe(false);
    expect(anon.json().flags.internal_exp).toBeUndefined();
    expect(
      (await http({ method: 'GET', url: '/flags', headers: bearer(user.at) })).json().flags
        .internal_exp,
    ).toBeUndefined();
    const ios = await http({
      method: 'GET',
      url: '/flags?platform=ios&appVersion=2.1.0',
      headers: bearer(user.at),
    });
    expect(ios.json().flags).toMatchObject({ ios_only: true, v2: true });
    const again = await http({
      method: 'GET',
      url: '/flags?platform=ios&appVersion=2.1.0',
      headers: bearer(user.at),
    });
    expect(again.json().flags.half).toBe(ios.json().flags.half);
    expect((await http({ method: 'GET', url: '/flags?platform=symbian' })).statusCode).toBe(400);

    const up = await http({
      method: 'PATCH',
      url: '/admin/flags/half',
      headers: bearer(ops.at),
      payload: { rolloutPercent: 0 },
    });
    expect(up.json().rolloutPercent).toBe(0);
    expect(up.json().public).toBe(true); // patch boshqa maydonda public'ni o'zgartirmaydi
    const pub = await http({
      method: 'PATCH',
      url: '/admin/flags/internal_exp',
      headers: bearer(ops.at),
      payload: { public: true },
    });
    expect(pub.json().public).toBe(true);
    expect((await http({ method: 'GET', url: '/flags' })).json().flags.internal_exp).toBe(true);
    // Admin bayroqni o'chiradi → GET /flags darhol (kesh tozalanadi) false qaytaradi.
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/admin/flags/new_player',
          headers: bearer(ops.at),
          payload: { enabled: false },
        })
      ).statusCode,
    ).toBe(200);
    expect((await http({ method: 'GET', url: '/flags' })).json().flags.new_player).toBe(false);
    expect(
      (await http({ method: 'DELETE', url: '/admin/flags/off', headers: bearer(ops.at) }))
        .statusCode,
    ).toBe(204);
    expect(
      (await http({ method: 'GET', url: '/admin/flags', headers: bearer(ops.at) })).json(),
    ).toHaveLength(5);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/flags',
          headers: bearer(viewer.at),
          payload: { ...base, key: 'zz', enabled: true, rolloutPercent: 1 },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("ilova versiyasi: admin o'rnatadi (step-up), mijoz tekshiradi", async () => {
    const pre = await http({ method: 'GET', url: '/app-version?platform=ios&version=1.0.0' });
    expect(pre.json()).toMatchObject({ minSupported: '0.0.0', updateRequired: false });
    const payload = {
      platform: 'ios',
      minSupported: '1.2.0',
      latest: '1.4.0',
      forceUpdate: true,
      storeUrl: 'https://apps.apple.com/app/id1',
    };
    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/app-versions',
          headers: bearer(sa.at),
          payload: { ...payload, latest: '1.0.0' },
        })
      ).statusCode,
    ).toBe(400);
    await h.stepUp(sa);
    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/app-versions',
          headers: bearer(sa.at),
          payload: { ...payload, latest: '1.0.0' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await http({ method: 'PUT', url: '/admin/app-versions', headers: bearer(sa.at), payload }))
        .statusCode,
    ).toBe(200);
    const old = await http({ method: 'GET', url: '/app-version?platform=ios&version=1.1.9' });
    expect(old.json()).toMatchObject({
      updateRequired: true,
      updateAvailable: true,
      forceUpdate: true,
      latest: '1.4.0',
    });
    const cur = await http({ method: 'GET', url: '/app-version?platform=ios&version=1.10.0' });
    expect(cur.json()).toMatchObject({ updateRequired: false, updateAvailable: false });
    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/app-versions',
          headers: bearer(viewer.at),
          payload,
        })
      ).statusCode,
    ).toBe(403);
  });

  // ---------------------------------------------------------------- analitika

  it('analitika va dashboard: hisoblagichlar, ruxsat', async () => {
    const track = await prisma.track.create({
      data: {
        slug: `t-${Date.now()}`,
        title: 'T',
        durationMs: 180_000,
        status: 'published',
        rightsHolderType: 'artist',
        ownerArtistId: (
          await prisma.artist.create({ data: { slug: `ar-${Date.now()}`, name: 'Ar' } })
        ).id,
      },
    });
    const now = new Date();
    await prisma.$executeRaw`INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, rights_holder_type, rights_holder_id, duration_listened_ms, track_duration_ms, counted, platform, city)
      VALUES (${now}, gen_random_uuid(), ${user.userId}::uuid, ${track.id}::uuid, 'artist', ${track.ownerArtistId}::uuid, 60000, 180000, true, 'android', 'Toshkent')`;
    await prisma.searchHistory.create({ data: { userId: user.userId, query: 'Shahzoda' } });
    const analyst = await h.makeAdmin('+998903200010', 'analytics.view', 'dashboard.view');
    const ov = await http({
      method: 'GET',
      url: '/admin/analytics/overview?days=7',
      headers: bearer(analyst.at),
    });
    expect(ov.statusCode).toBe(200);
    const body = ov.json();
    expect(body.dau).toHaveLength(7);
    expect(body.dau.at(-1)).toMatchObject({ dau: 1, wau: 1, mau: 1 });
    expect(body.realtime).toBe(1);
    expect(body.topSearches).toEqual([{ query: 'shahzoda', count: 1 }]);
    expect(body.regions[0]).toEqual({ name: 'Toshkent', users: 1 });
    expect(body.funnel.map((f: { step: string }) => f.step)).toEqual([
      'signup',
      'firstPlay',
      'day7',
    ]);
    expect(body.funnel[1].value).toBe(1);
    const d = await http({
      method: 'GET',
      url: '/admin/dashboard/summary',
      headers: bearer(analyst.at),
    });
    expect(d.json().kpis).toMatchObject({ dau: 1, playsToday: 1, activeSubscriptions: 1 });
    expect(
      (await http({ method: 'GET', url: '/admin/analytics/overview', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/dashboard/summary', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(200);
  });

  // ---------------------------------------------------------------- xavfsizlik

  it("/admin/me: ruxsatlar ro'yxati; oddiy foydalanuvchi 403", async () => {
    const me = await http({ method: 'GET', url: '/admin/me', headers: bearer(viewer.at) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      id: viewer.userId,
      permissions: ['dashboard.view'],
      totpEnabled: true,
    });
    expect(
      (await http({ method: 'GET', url: '/admin/me', headers: bearer(sa.at) })).json().permissions
        .length,
    ).toBeGreaterThan(30);
    expect(
      (await http({ method: 'GET', url: '/admin/me', headers: bearer(user.at) })).statusCode,
    ).toBe(403);
  });

  it("rollar va adminlar: maxsus rol, to'rt ko'z bilan berish, o'chirish", async () => {
    await h.stepUp(sa);
    const role = await http({
      method: 'POST',
      url: '/admin/roles',
      headers: bearer(sa.at),
      payload: {
        code: 'support_lead',
        name: 'Support lead',
        description: '',
        permissions: ['support.manage', 'users.read'],
      },
    });
    expect(role.statusCode).toBe(201);
    expect(role.json()).toMatchObject({
      builtin: false,
      memberCount: 0,
      permissions: ['support.manage', 'users.read'],
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/roles',
          headers: bearer(sa.at),
          payload: { name: 'X', permissions: ['nope.perm'] },
        })
      ).statusCode,
    ).toBe(400);
    const target = await h.makeUser('+998903200011');
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/admins',
          headers: bearer(sa.at),
          payload: { userId: sa.userId, roleIds: [role.json().id] },
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    const req = await http({
      method: 'POST',
      url: '/admin/admins',
      headers: bearer(sa.at),
      payload: { phone: '+998903200011', roleIds: [role.json().id], reason: 'yangi xodim' },
    });
    expect(req.statusCode).toBe(202);
    expect(await prisma.adminRoleAssignment.count({ where: { userId: target.userId } })).toBe(0);
    expect((await approveAs(sa2, req.json().approvalRequest.id)).statusCode).toBe(200);
    expect(await prisma.adminRoleAssignment.count({ where: { userId: target.userId } })).toBe(1);
    const admins = await http({ method: 'GET', url: '/admin/admins', headers: bearer(sa.at) });
    expect(admins.json().find((a: { id: string }) => a.id === target.userId)).toMatchObject({
      status: 'active',
      roleIds: [role.json().id],
    });

    // A'zosi bor rolga ruxsat qo'shish — to'rt ko'z; olib tashlash — darhol.
    const add = await http({
      method: 'PATCH',
      url: `/admin/roles/${role.json().id}`,
      headers: bearer(sa.at),
      payload: { permissions: ['support.manage', 'users.read', 'users.block'] },
    });
    expect(add.statusCode).toBe(202);
    expect((await approveAs(sa2, add.json().approvalRequest.id)).statusCode).toBe(200);
    const rem = await http({
      method: 'PATCH',
      url: `/admin/roles/${role.json().id}`,
      headers: bearer(sa.at),
      payload: { permissions: ['support.manage'] },
    });
    expect(rem.statusCode).toBe(200);
    expect(rem.json().permissions).toEqual(['support.manage']);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/admin/roles/${role.json().id}`,
          headers: bearer(sa.at),
        })
      ).json().code,
    ).toBe('ROLE_IN_USE');

    const de = await http({
      method: 'PATCH',
      url: `/admin/admins/${target.userId}`,
      headers: bearer(sa.at),
      payload: { status: 'inactive' },
    });
    expect(de.statusCode).toBe(200);
    expect(await prisma.adminRoleAssignment.count({ where: { userId: target.userId } })).toBe(0);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/admin/roles/${role.json().id}`,
          headers: bearer(sa.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/admins/${sa.userId}`,
          headers: bearer(sa.at),
          payload: { status: 'inactive' },
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    expect(
      (await http({ method: 'GET', url: '/admin/roles', headers: bearer(viewer.at) })).statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/admins', headers: bearer(finance.at) })).statusCode,
    ).toBe(403);
    // Tasdiqlash ruxsati: viewer roles.grant so'rovini ko'rmaydi.
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/approval-requests?status=pending',
          headers: bearer(viewer.at),
        })
      ).json(),
    ).toEqual([]);
  });

  it("SEC2-N12: super adminni o'chirish — faqat super admin so'raydi, boshqa super admin tasdiqlaydi", async () => {
    const sa3 = await h.makeAdmin('+998903200012', '*');
    const mgr = await h.makeAdmin('+998903200013', 'admins.manage');
    await h.stepUp(sa);
    await h.stepUp(mgr);
    const superCount = () =>
      prisma.adminRoleAssignment.count({
        where: { userId: sa3.userId, adminRole: { grantsAll: true } },
      });
    // admins.manage bor, lekin super emas — rad
    const byMgr = await http({
      method: 'PATCH',
      url: `/admin/admins/${sa3.userId}`,
      headers: bearer(mgr.at),
      payload: { status: 'inactive' },
    });
    expect(byMgr.statusCode).toBe(403);
    expect(byMgr.json().code).toBe('SUPER_ADMIN_REQUIRED');
    // Super admin so'raydi → 202, darhol o'chmaydi
    const req = await http({
      method: 'PATCH',
      url: `/admin/admins/${sa3.userId}`,
      headers: bearer(sa.at),
      payload: { status: 'inactive', reason: 'ketdi' },
    });
    expect(req.statusCode).toBe(202);
    expect(req.json()).toMatchObject({
      approvalRequired: true,
      approvalRequest: {
        action: 'admins.deactivate_super',
        status: 'pending',
        entityId: sa3.userId,
      },
    });
    expect(await superCount()).toBe(1);
    // Takroriy ochiq so'rov — 409; umumiy endpoint orqali yaratib bo'lmaydi (internalOnly)
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/admins/${sa3.userId}`,
          headers: bearer(sa.at),
          payload: { status: 'inactive' },
        })
      ).json().code,
    ).toBe('APPROVAL_DUPLICATE');
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/approval-requests',
          headers: bearer(sa.at),
          payload: {
            action: 'admins.deactivate_super',
            payload: { userId: sa3.userId },
            reason: 'x',
          },
        })
      ).json().code,
    ).toBe('APPROVAL_ACTION_UNSUPPORTED');
    // O'zi tasdiqlay olmaydi; super bo'lmagan tasdiqlovchi — bajarilmaydi
    expect((await approveAs(sa, req.json().approvalRequest.id)).json().code).toBe('FOUR_EYES_SELF');
    expect((await approveAs(mgr, req.json().approvalRequest.id)).json().status).toBe('failed');
    expect(await superCount()).toBe(1);
    // Yangi so'rov, boshqa super admin tasdiqlaydi → o'chiriladi, audit yoziladi
    const req2 = await http({
      method: 'PATCH',
      url: `/admin/admins/${sa3.userId}`,
      headers: bearer(sa.at),
      payload: { status: 'inactive' },
    });
    expect(req2.statusCode).toBe(202);
    const ok = await approveAs(sa2, req2.json().approvalRequest.id);
    expect(ok.json().status).toBe('executed');
    expect(await prisma.adminRoleAssignment.count({ where: { userId: sa3.userId } })).toBe(0);
    expect(
      await prisma.auditLog.count({ where: { action: 'approval.execute', entityId: sa3.userId } }),
    ).toBe(1);
    // Oddiy (super bo'lmagan) xodim — avvalgidek darhol
    const plain = await http({
      method: 'PATCH',
      url: `/admin/admins/${mgr.userId}`,
      headers: bearer(sa.at),
      payload: { status: 'inactive' },
    });
    expect(plain.statusCode).toBe(200);
  });

  it('kirishlar tarixi va audit: qidiruv, CSV (step-up, formula himoyasi)', async () => {
    await prisma.adminLoginHistory.create({
      data: {
        userId: sa.userId,
        identifier: 'sa@zornavo.uz',
        success: false,
        failReason: 'totp_invalid',
        ip: '213.230.64.10',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120',
      },
    });
    const lg = await http({ method: 'GET', url: '/admin/logins', headers: bearer(sa.at) });
    expect(lg.json()[0]).toMatchObject({
      result: 'failed',
      reason: 'totp_invalid',
      device: 'Chrome · macOS',
      ip: '213.230.64.10',
    });
    expect(
      (await http({ method: 'GET', url: '/admin/logins', headers: bearer(viewer.at) })).statusCode,
    ).toBe(403);

    await prisma.auditLog.create({
      data: {
        actorUserId: sa.userId,
        action: 'test.formula',
        entityType: 'x',
        entityId: '=HYPERLINK("http://evil")',
      },
    });
    const au = await http({
      method: 'GET',
      url: '/admin/audit?action=plan.',
      headers: bearer(sa.at),
    });
    expect(au.statusCode).toBe(200);
    expect(au.json().length).toBeGreaterThan(0);
    expect(au.json().every((r: { action: string }) => r.action.startsWith('plan.'))).toBe(true);
    await h.expireStepUp(sa);
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/audit/export.csv?action=test.',
          headers: bearer(sa.at),
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    await h.stepUp(sa);
    const csv = await http({
      method: 'GET',
      url: '/admin/audit/export.csv?action=test.',
      headers: bearer(sa.at),
    });
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers['content-type'])).toContain('text/csv');
    const text = (csv as unknown as { body: string }).body;
    expect(text).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(await prisma.auditLog.count({ where: { action: 'audit.export' } })).toBe(1);
    expect(
      (await http({ method: 'GET', url: '/admin/audit', headers: bearer(viewer.at) })).statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/audit?limit=100000', headers: bearer(sa.at) }))
        .statusCode,
    ).toBe(400);
  });

  it("IP ro'yxati: to'rt ko'z, bloklanishdan himoya, cheklov amalda", async () => {
    const inside = '10.99.1.5';
    await h.stepUp(sa);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/ipAllowlist',
          headers: bearer(sa.at),
          payload: { cidr: '999.1.1.1/8' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/security/ip-allowlist/enforcement',
          headers: bearer(sa.at),
          payload: { enabled: true },
        })
      ).json().code,
    ).toBe('IP_ALLOWLIST_EMPTY');
    const add = await http({
      method: 'POST',
      url: '/admin/ipAllowlist',
      headers: bearer(sa.at),
      payload: { cidr: '10.99.0.0/16', label: 'Ofis' },
    });
    expect(add.statusCode).toBe(202);
    expect((await approveAs(sa2, add.json().approvalRequest.id)).statusCode).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/admin/ipAllowlist', headers: bearer(sa.at) })).json(),
    ).toEqual([expect.objectContaining({ cidr: '10.99.0.0/16', label: 'Ofis' })]);

    // SEC2-08: umumiy PUT /admin/settings orqali yoqish (IP tekshiruvisiz, security.manage'siz) — rad.
    const generic = await http({
      method: 'PUT',
      url: '/admin/settings/admin_ip_allowlist_enabled',
      headers: bearer(sa.at),
      payload: { value: true },
    });
    expect(generic.statusCode).toBe(400);
    expect(generic.json()).toMatchObject({
      code: 'SETTING_DEDICATED_ENDPOINT',
      details: { endpoint: '/admin/security/ip-allowlist/enforcement' },
    });
    expect(
      await prisma.approvalRequest.count({
        where: {
          actionType: 'settings.update',
          entityId: 'admin_ip_allowlist_enabled',
          status: 'pending',
        },
      }),
    ).toBe(0);
    // Joriy IP ro'yxatda emas — yoqishga ruxsat yo'q.
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/security/ip-allowlist/enforcement',
          headers: bearer(sa.at),
          payload: { enabled: true },
        })
      ).json().code,
    ).toBe('LOCKOUT_PREVENTED');
    const en = await http({
      method: 'POST',
      url: '/admin/security/ip-allowlist/enforcement',
      headers: bearer(sa.at),
      payload: { enabled: true },
      remoteAddress: inside,
    });
    expect(en.statusCode).toBe(202);
    expect((await approveAs(sa2, en.json().approvalRequest.id)).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 16_000)); // guard keshi (15 s)

    const blocked = await http({
      method: 'GET',
      url: '/admin/me',
      headers: bearer(sa.at),
      remoteAddress: '192.0.2.10',
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('IP_NOT_ALLOWED');
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/me',
          headers: bearer(sa.at),
          remoteAddress: inside,
        })
      ).statusCode,
    ).toBe(200);
    // /admin dan tashqari marshrutlar cheklanmaydi.
    expect(
      (await http({ method: 'GET', url: '/flags', remoteAddress: '192.0.2.10' })).statusCode,
    ).toBe(200);
    // O'zini chiqarib yuboradigan o'chirish rad etiladi.
    await h.stepUp(sa);
    const rm = await http({
      method: 'DELETE',
      url: `/admin/ipAllowlist/${encodeURIComponent('10.99.0.0/16')}`,
      headers: bearer(sa.at),
      remoteAddress: inside,
    });
    expect(rm.statusCode).toBe(202); // bo'sh ro'yxat = cheklov yo'q → bloklanmaydi
    const add2 = await http({
      method: 'POST',
      url: '/admin/ipAllowlist',
      headers: bearer(sa.at),
      payload: { cidr: '172.16.0.0/12' },
      remoteAddress: inside,
    });
    expect(add2.statusCode).toBe(202);

    // Tozalash: cheklovni to'g'ridan-to'g'ri o'chiramiz.
    await prisma.setting.deleteMany({ where: { key: 'admin_ip_allowlist_enabled' } });
    await prisma.$executeRaw`DELETE FROM ip_allowlist`;
  });
});
