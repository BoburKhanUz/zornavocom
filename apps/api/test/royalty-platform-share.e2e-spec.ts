/**
 * Alohida platforma ulushi va avtomatik ayirmalar (e2e): ruxsat va step-up, muddat qoidalari, tarix, to'lovdan
 * komissiya va soliq ayirilishi, hisobda 20% / standart 30%, qayta tekshiruv (verify).
 */
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { PlatformShareNoticeService } from '../src/royalty/platform-share-notice.service';
import { earliestRaiseMonth } from '../src/royalty/platform-share-rules';
import { PlatformShareService } from '../src/royalty/platform-share.service';
import { addMonths } from '../src/royalty/royalty-calc';
import { nextMonth, tashkentMonth, tashkentMonthRange } from '../src/royalty/royalty-rules';
import { SettingsService } from '../src/settings/settings.service';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Alohida platforma ulushi, komissiya va soliq', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  const now = tashkentMonth(new Date());
  const past = addMonths(now, -1);
  const cur = now.slice(0, 7);
  const next = nextMonth(now).slice(0, 7);
  const earliest = earliestRaiseMonth(new Date(), 30);
  const from = earliest.slice(0, 7);
  let boss: TestAdmin;
  let reader: TestAdmin;
  let a1 = '';
  let a2 = '';
  const url = '/admin/royalties/platform-shares';
  const set = (admin: TestAdmin, b: Record<string, unknown>) =>
    http({
      method: 'POST',
      url,
      headers: bearer(admin.at),
      payload: { holderType: 'artist', holderId: a1, ...b },
    });

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await prisma.$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('play_events', 3, 1)`);
    boss = await h.makeAdmin(
      '+998903300001',
      'royalty.read',
      'royalty.calculate',
      'royalty.approve',
    );
    reader = await h.makeAdmin('+998903300002', 'royalty.read');
    const mk = async (name: string) => {
      const a = await prisma.artist.create({ data: { slug: `${name}-${Date.now()}`, name } });
      const t = await prisma.track.create({
        data: {
          slug: `t-${name}-${Date.now()}`,
          title: name,
          durationMs: 180_000,
          status: 'published',
          rightsHolderType: 'artist',
          ownerArtistId: a.id,
        },
      });
      const at = new Date(tashkentMonthRange(past).start.getTime() + 5 * 86400_000);
      await prisma.$executeRaw`INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, rights_holder_type, rights_holder_id, duration_listened_ms, track_duration_ms, counted, received_at)
        VALUES (${at}, ${randomUUID()}::uuid, ${randomUUID()}::uuid, ${t.id}::uuid, 'artist', ${a.id}::uuid, 60000, 180000, true, ${at})`;
      return a.id;
    };
    a1 = await mk('mashhur');
    a2 = await mk('oddiy');
  });
  after(async () => {
    await app.close();
  });

  it('standart 30%; faqat royalty.approve + step-up oʻzgartiradi', async () => {
    const v = await http({
      method: 'GET',
      url: `${url}?holderType=artist&holderId=${a1}`,
      headers: bearer(reader.at),
    });
    expect(v.json()).toMatchObject({
      standardBps: 3000,
      currentBps: 3000,
      custom: false,
      history: [],
      currentMonth: cur,
      nextMonth: next,
    });
    expect((await set(reader, { shareBps: 2000, month: next })).statusCode).toBe(403);
    await h.expireStepUp(boss);
    expect((await set(boss, { shareBps: 2000, month: next })).json().code).toBe('STEP_UP_REQUIRED');
    await h.stepUp(boss);
    expect((await set(boss, { shareBps: 10_001, month: next })).statusCode).toBe(400);
    expect((await set(boss, { holderId: randomUUID(), shareBps: 1, month: next })).statusCode).toBe(
      404,
    );
  });

  it('oʻtgan oy — rad; joriy oydan faqat kamaytirish; oshirish — kamida 30 kunlik xabardan keyin', async () => {
    expect((await set(boss, { shareBps: 2000, month: past.slice(0, 7) })).json().code).toBe(
      'PLATFORM_SHARE_PAST',
    );
    expect((await set(boss, { shareBps: 4000, month: cur })).json().code).toBe(
      'PLATFORM_SHARE_NOTICE',
    );
    const low = await set(boss, { shareBps: 2000, month: cur, note: 'Shartnoma 12' });
    expect(low.statusCode).toBe(200);
    expect(low.json()).toMatchObject({ currentBps: 2000, custom: true, noticeDays: 30 });
    // Muddatdan bir oy oldin ham rad (standartga qaytish ham oshirish hisoblanadi)
    const early = addMonths(earliest, -1).slice(0, 7);
    for (const shareBps of [4000, null]) {
      const r = await set(boss, { shareBps, month: early });
      expect(r.json()).toMatchObject({
        code: 'PLATFORM_SHARE_NOTICE',
        details: { days: 30, earliestMonth: from },
      });
    }
    const up = await set(boss, { shareBps: 4000, month: from });
    expect(up.json()).toMatchObject({
      currentBps: 2000,
      custom: true,
      earliestRaiseMonth: from,
    });
    expect(up.json().history).toMatchObject([
      { month: from, shareBps: 4000 },
      { month: cur, shareBps: 2000, note: 'Shartnoma 12' },
    ]);
    // Standartga qaytarish — rejalashtirilgan 40% o'rniga (kamayish, muddat kutilmaydi)
    const back = await set(boss, { shareBps: null, month: from });
    expect(back.json().history).toHaveLength(2);
    expect(back.json().history[0]).toMatchObject({ month: from, shareBps: null });
    const list = await http({
      method: 'GET',
      url: `${url}/current`,
      headers: bearer(reader.at),
    });
    expect(list.json()).toEqual({
      standardBps: 3000,
      holders: [{ holderType: 'artist', holderId: a1, shareBps: 2000 }],
    });
  });

  it('standart 30% → 40%: sozlama oʻzgarsa ham muddatgacha 30% saqlanadi, sheriklarga xabar boradi', async () => {
    const shares = app.get(PlatformShareService);
    const notices = app.get(PlatformShareNoticeService);
    const [u1, u2] = await Promise.all(
      ['+998903300011', '+998903300012'].map((phone) =>
        prisma.user.create({ data: { phone, displayName: 'Ega' } }),
      ),
    );
    await prisma.artistMember.create({ data: { artistId: a1, userId: u1!.id, role: 'owner' } });
    await prisma.artistMember.create({ data: { artistId: a2, userId: u2!.id, role: 'owner' } });
    // a1: 20% hozirdan, muddatdan keyin standart (30%) — ikkala o'zgarish xabari
    expect(await notices.sendPending()).toEqual({ changes: 2, notified: 2 });

    await app.get(SettingsService).set('platform_share_bps', 4000, boss.userId);
    expect(await shares.standard(past)).toBe(3000);
    expect(await shares.standard(now)).toBe(3000);
    expect(await shares.standard(addMonths(earliest, -1))).toBe(3000);
    expect(await shares.standard(earliest)).toBe(4000);
    expect(await shares.schedule('artist', a2)).toEqual({
      currentBps: 3000,
      upcoming: [{ month: from, shareBps: 4000 }],
    });
    expect(await notices.sendPending()).toEqual({ changes: 1, notified: 2 });
    expect(await notices.sendPending()).toEqual({ changes: 0, notified: 0 });
    const n = await prisma.notification.findMany({ where: { userId: u2!.id } });
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({
      type: 'system',
      titleKey: 'notifications.platform_share_changed',
      params: {
        holder: 'oddiy',
        from: '30',
        to: '40',
        date: `01.${earliest.slice(5, 7)}.${earliest.slice(0, 4)}`,
      },
    });
  });

  it('toʻlovdan komissiya va QQS ayriladi, keyin 20% / 30% boʻlinadi', async () => {
    // O'tgan oyda ham amal qilgan kelishuv (API orqali orqaga yozib bo'lmaydi — bevosita bazaga).
    await prisma.platformShareRate.create({
      data: {
        holderType: 'artist',
        artistId: a1,
        shareBps: 2000,
        validFrom: new Date(`${past}T00:00:00Z`),
      },
    });
    const settings = app.get(SettingsService);
    await settings.set(
      'payment_fees_bps',
      { click: 200, payme: 0, uzum: 0, card: 0, app_store: 0, google_play: 0 },
      boss.userId,
    );
    await settings.set('revenue_tax', { mode: 'vat_included', bps: 1200 }, boss.userId);
    await prisma.payment.create({
      data: {
        purpose: 'subscription',
        provider: 'click',
        status: 'succeeded',
        amountMinor: 3_000_000n,
        orderRef: `o-${Date.now()}`,
        paidAt: new Date(tashkentMonthRange(past).start.getTime() + 86400_000),
      },
    });
    const post = (u: string, payload: Record<string, unknown> = {}) =>
      http({ method: 'POST', url: u, headers: bearer(boss.at), payload });
    const period = (await post('/admin/royalties/periods', { month: past.slice(0, 7) })).json();
    expect((await post(`/admin/royalties/periods/${period.id}/sync-revenue`)).json()).toEqual({
      recognized: 1,
      inputs: 1,
    });
    const run = (await post(`/admin/royalties/periods/${period.id}/runs`, { inline: true })).json();
    // 3 000 000 − 60 000 (2%) − 321 429 (QQS) = 2 618 571 → har artistga 1 309 285,5
    expect(run).toMatchObject({ status: 'completed', netRevenueMinor: '2618571' });
    expect(BigInt(run.poolMinor) + BigInt(run.platformShareMinor)).toBe(2_618_571n);
    const d = (
      await http({
        method: 'GET',
        url: `/admin/royalties/runs/${run.id}`,
        headers: bearer(reader.at),
      })
    ).json();
    const of = (id: string) => d.statements.find((s: { holderId: string }) => s.holderId === id);
    expect(of(a1).platformShareBps).toBe(2000);
    expect(of(a2).platformShareBps).toBe(3000);
    expect(Math.abs(Number(of(a1).amountMinor) - 1_309_285.5 * 0.8)).toBeLessThanOrEqual(2);
    expect(Math.abs(Number(of(a2).amountMinor) - 1_309_285.5 * 0.7)).toBeLessThanOrEqual(2);
    const verify = await http({
      method: 'POST',
      url: `/admin/royalties/runs/${run.id}/verify`,
      headers: bearer(boss.at),
    });
    expect(verify.json()).toMatchObject({ inputsMatch: true, resultMatch: true });
  });

  it('30 kunlik qoida har uch stavkada: standart, sanʼatkor va leybl — muddatgacha har oyda eski ulush', async () => {
    const shares = app.get(PlatformShareService);
    await prisma.platformShareRate.deleteMany();
    await prisma.platformShareStandard.deleteMany();
    await prisma.setting.deleteMany({ where: { key: 'platform_share_bps' } });
    await flushRedis();
    const label = await prisma.label.create({ data: { slug: `l-${Date.now()}`, name: 'Leybl' } });
    const holders = [
      { holderType: 'artist', holderId: a1, old: 2000, raised: 3500 },
      { holderType: 'label', holderId: label.id, old: 2500, raised: 4500 },
    ] as const;
    for (const { holderType, holderId, old, raised } of holders) {
      const send = (shareBps: number | null, month: string) =>
        set(boss, { holderType, holderId, shareBps, month });
      expect((await send(old, cur)).statusCode).toBe(200);
      for (let m = now; m < earliest; m = nextMonth(m))
        for (const bps of [raised, old + 1, null])
          expect((await send(bps, m.slice(0, 7))).json().code).toBe('PLATFORM_SHARE_NOTICE');
      expect((await send(raised, from)).statusCode).toBe(200);
    }
    await app.get(SettingsService).set('platform_share_bps', 4000, boss.userId);

    const at = async (month: string, holderType: 'artist' | 'label', holderId: string) =>
      (await shares.effective(month)).find(
        (r) => r.holderType === holderType && r.holderId === holderId,
      )?.shareBps ?? (await shares.standard(month));
    // Eʼlon qilingan oydan toki muddatgacha — eski ulush; muddatdan keyin — yangisi.
    for (let m = now; m <= addMonths(earliest, 2); m = nextMonth(m)) {
      const due = m >= earliest;
      for (const { holderType, holderId, old, raised } of holders)
        expect([m, await at(m, holderType, holderId)]).toEqual([m, due ? raised : old]);
      expect([m, await at(m, 'artist', a2)]).toEqual([m, due ? 4000 : 3000]);
    }
    // Yangi ulush boshlanadigan kungacha haqiqatan ham kamida 30 toʻliq kun bor.
    expect(tashkentMonthRange(earliest).start.getTime() - Date.now()).toBeGreaterThanOrEqual(
      30 * 86400_000,
    );
  });

  it('bekor qilingan oshirish — alohida xabar; kech qolgan xabar xato sifatida qayd etiladi', async () => {
    const notices = app.get(PlatformShareNoticeService);
    const settings = app.get(SettingsService);
    await prisma.platformShareRate.deleteMany();
    await prisma.platformShareStandard.deleteMany();
    await prisma.setting.deleteMany({ where: { key: 'platform_share_bps' } });
    await prisma.notification.deleteMany();
    await flushRedis();
    const owner = await prisma.artistMember.findFirstOrThrow({ where: { artistId: a2 } });
    const sent = async () => {
      await notices.sendPending();
      const rows = await prisma.notification.findMany({
        where: { userId: owner.userId },
        orderBy: { createdAt: 'asc' },
      });
      await prisma.notification.deleteMany();
      return rows.map((r) => {
        const p = r.params as { from: string; to: string };
        return [r.titleKey, p.from, p.to];
      });
    };
    const changed = 'notifications.platform_share_changed';
    await settings.set('platform_share_bps', 4000, boss.userId);
    expect(await sent()).toEqual([[changed, '30', '40']]);
    await settings.set('platform_share_bps', 3000, boss.userId);
    expect(await sent()).toEqual([['notifications.platform_share_cancelled', '40', '30']]);
    // 40% eʼlon qilinib, 35% ga tushirildi: hozirgi ulush 30% — «avval 40%» deyilmaydi
    await settings.set('platform_share_bps', 4000, boss.userId);
    await sent();
    await settings.set('platform_share_bps', 3500, boss.userId);
    expect(await sent()).toEqual([[changed, '30', '35']]);

    const errors: unknown[] = [];
    const logger = (notices as unknown as { logger: { error: (x: unknown) => void } }).logger;
    logger.error = (x) => void errors.push(x);
    await settings.set('platform_share_bps', 4500, boss.userId);
    await prisma.$executeRaw`UPDATE platform_share_standards SET updated_at = now() - interval '40 days' WHERE notified_at IS NULL`;
    // Muddat uzaytirilsa, shu oy endi "kech" hisoblanadi (soatni surmasdan tekshirish)
    await settings.set('platform_share_notice_days', 120, boss.userId);
    expect(await sent()).toEqual([[changed, '30', '45']]);
    expect(errors).toHaveLength(1);
    await settings.set('platform_share_notice_days', 30, boss.userId);
  });

  it('DB: notoʻgʻri ulush va oy oʻrtasi rad etiladi', async () => {
    const bad = (data: { shareBps: number; validFrom: Date }) =>
      prisma.platformShareRate.create({ data: { holderType: 'artist', artistId: a2, ...data } });
    await expect(
      bad({ shareBps: 10_001, validFrom: new Date(`${now}T00:00:00Z`) }),
    ).rejects.toThrow();
    await expect(
      bad({ shareBps: 1000, validFrom: new Date(`${cur}-15T00:00:00Z`) }),
    ).rejects.toThrow();
  });
});
