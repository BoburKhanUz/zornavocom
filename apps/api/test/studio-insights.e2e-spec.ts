import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, phoneLogin, smsStepUp } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const text = (r: unknown) => (r as { body: string }).body;
const daysAgo = (n: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - n));
};

/** Studio: statistika (publisher filtri), daromad hisobotlari, CSV, balans, rekvizit, chiqarib olish, izohlar. */
describe("Studio API: statistika, daromad, to'lovlar, izohlar", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const u: Record<string, { userId: string; at: string }> = {};
  const ids: Record<string, string> = {};
  const P = {
    artist: '+998905000001',
    labelOwner: '+998905000002',
    labelViewer: '+998905000003',
    stranger: '+998905000004',
    fan: '+998905000005',
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    for (const [k, phone] of Object.entries(P)) u[k] = await phoneLogin(app, http, phone);
    const artist = await prisma.artist.create({
      data: { slug: 'nilufar', name: 'Nilufar', followerCount: 120 },
    });
    const label = await prisma.label.create({
      data: { slug: 'lbl', name: 'Lbl', status: 'active' },
    });
    Object.assign(ids, { artist: artist.id, label: label.id });
    await prisma.artistMember.create({
      data: { artistId: artist.id, userId: u.artist.userId, role: 'owner' },
    });
    await prisma.labelMember.createMany({
      data: [
        { labelId: label.id, userId: u.labelOwner.userId, role: 'owner' },
        { labelId: label.id, userId: u.labelViewer.userId, role: 'viewer' },
      ],
    });
    await prisma.labelArtist.create({
      data: { labelId: label.id, artistId: artist.id, canViewRevenue: false },
    });

    const mk = async (slug: string, label?: string) =>
      prisma.track.create({
        data: {
          slug,
          title: slug,
          status: 'published',
          durationMs: 200_000,
          rightsHolderType: label ? 'label' : 'artist',
          ownerArtistId: label ? null : artist.id,
          ownerLabelId: label ?? null,
          artists: { create: { artistId: artist.id, role: 'primary' } },
        },
      });
    const indie = await mk('indie');
    const lt = await mk('label-track', label.id);
    Object.assign(ids, { indie: indie.id, lt: lt.id });
    for (let i = 0; i < 10; i++) {
      await prisma.dailyTrackStats.create({
        data: {
          date: daysAgo(i),
          trackId: indie.id,
          plays: 10,
          uniqueListeners: 5,
          likes: 1,
          bySource: { search: 6, playlist: 4 },
          byCity: { 'UZ:Toshkent': 7, 'UZ:Samarqand': 3 },
          byPlatform: { android: 8, web: 2 },
        },
      });
      await prisma.dailyTrackStats.create({
        data: {
          date: daysAgo(i),
          trackId: lt.id,
          plays: 100,
          uniqueListeners: 50,
          likes: 2,
          bySource: { radio: 100 },
        },
      });
      await prisma.dailyArtistStats.create({
        data: { date: daysAgo(i), artistId: artist.id, newFollowers: 3, lostFollowers: 1 },
      });
    }
    // Eski davr (oldingi oyna) — taqqoslash uchun
    await prisma.dailyTrackStats.create({
      data: { date: daysAgo(40), trackId: indie.id, plays: 50, uniqueListeners: 20 },
    });

    // Royalti: tasdiqlangan davr, artist va leybl hisobotlari
    const period = await prisma.royaltyPeriod.create({
      data: {
        periodStart: new Date('2026-11-01'),
        periodEnd: new Date('2026-11-30'),
        status: 'calculated',
      },
    });
    const run = await prisma.royaltyCalculationRun.create({
      data: {
        periodId: period.id,
        runNumber: 1,
        status: 'approved',
        configSnapshot: {},
        inputsHash: 'x'.repeat(64),
        totalCountedPlays: 10_000n,
      },
    });
    await prisma.royaltyPeriod.update({
      where: { id: period.id },
      data: { approvedRunId: run.id, status: 'approved' },
    });
    const sa = await prisma.royaltyStatement.create({
      data: {
        runId: run.id,
        periodId: period.id,
        holderType: 'artist',
        artistId: artist.id,
        countedPlays: 300n,
        amountMinor: 300_000_000n,
        status: 'final',
      },
    });
    await prisma.royaltyStatementLine.create({
      data: {
        statementId: sa.id,
        trackId: indie.id,
        countedPlays: 300n,
        amountMinor: 300_000_000n,
      },
    });
    const sl = await prisma.royaltyStatement.create({
      data: {
        runId: run.id,
        periodId: period.id,
        holderType: 'label',
        labelId: label.id,
        countedPlays: 1000n,
        amountMinor: 900_000_000n,
        status: 'final',
      },
    });
    await prisma.royaltyStatementLine.create({
      data: { statementId: sl.id, trackId: lt.id, countedPlays: 1000n, amountMinor: 900_000_000n },
    });
    Object.assign(ids, { sa: sa.id, sl: sl.id });
    // Balans: 3 000 000 so'm royalti
    await prisma.ledgerEntry.create({
      data: {
        holderType: 'artist',
        artistId: artist.id,
        type: 'royalty',
        amountMinor: 300_000_000n,
        statementId: sa.id,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        holderType: 'label',
        labelId: label.id,
        type: 'royalty',
        amountMinor: 900_000_000n,
        statementId: sl.id,
      },
    });
  });

  after(async () => {
    await app.close();
  });

  it('artist statistikasi: jami, oldingi davr, manbalar, shaharlar, publisher filtri', async () => {
    const all = (
      await http({
        method: 'GET',
        url: '/studio/artist/stats?range=28d',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(all.totals.streams.value).toBe(1100);
    expect(all.totals.followers).toEqual({ value: 120, previous: 100 });
    expect(all.series).toHaveLength(28);
    expect(all.sources).toEqual(
      expect.arrayContaining([
        { source: 'radio', streams: 1000 },
        { source: 'search', streams: 60 },
      ]),
    );
    const ind = (
      await http({
        method: 'GET',
        url: '/studio/artist/stats?range=28d&publisher=independent',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(ind.totals.streams).toEqual({ value: 100, previous: 50 });
    expect(ind.geography[0]).toEqual({
      country: 'UZ',
      city: 'Toshkent',
      listeners: 0,
      streams: 70,
    });
    expect(ind.devices.find((d: { device: string }) => d.device === 'android').share).toBe(0.8);
    expect(ind.topTracks[0]).toMatchObject({ id: ids.indie, streams: 100 });
    const byLabel = (
      await http({
        method: 'GET',
        url: `/studio/artist/stats?publisher=${ids.label}`,
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(byLabel.totals.streams.value).toBe(1000);
    expect(
      (
        await http({
          method: 'GET',
          url: '/studio/artist/stats?publisher=00000000-0000-4000-8000-000000000000',
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: '/studio/artist/stats?range=1y',
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/artist/stats?artistId=${ids.artist}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    const csv = await http({
      method: 'GET',
      url: '/studio/artist/stats/csv?range=7d',
      headers: bearer(u.artist.at),
    });
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(text(csv).split('\n')[0]).toBe('date,streams,listeners,followers,likes');
  });

  it("leybl statistikasi faqat o'z treklari; trek/reliz statistikasi egalik bilan", async () => {
    const l = (
      await http({ method: 'GET', url: '/studio/label/stats', headers: bearer(u.labelViewer.at) })
    ).json();
    expect(l.totals.streams.value).toBe(1000);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/label/stats?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    const t = (
      await http({
        method: 'GET',
        url: `/studio/tracks/${ids.indie}/stats?range=7d`,
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(t).toMatchObject({ id: ids.indie, totals: { streams: 70 } });
    expect(t.cities[0]).toEqual({ city: 'Toshkent', streams: 49 });
    // Leybl a'zosi mustaqil trek statistikasini ko'rmaydi
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/tracks/${ids.indie}/stats`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/tracks/${ids.lt}/stats`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(200);
  });

  it('daromad: artist hisobotlari, canViewRevenue, batafsil, CSV, leybl izolyatsiyasi', async () => {
    let list = (
      await http({
        method: 'GET',
        url: '/studio/artist/revenue/statements',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(list).toEqual([
      expect.objectContaining({
        id: ids.sa,
        period: '2026-11',
        countedStreams: 300,
        netUzs: 3_000_000,
        status: 'calculated',
        labelId: null,
        sharePercent: 3,
      }),
    ]);
    // canViewRevenue=false — leybl hisobotini ko'rmaydi
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/artist/revenue/statements?publisher=${ids.label}`,
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/artist/revenue/statements/${ids.sl}`,
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(404);
    await prisma.labelArtist.updateMany({
      where: { labelId: ids.label, artistId: ids.artist },
      data: { canViewRevenue: true },
    });
    list = (
      await http({
        method: 'GET',
        url: '/studio/artist/revenue/statements',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(list.map((s: { labelId: string | null }) => s.labelId).sort()).toEqual(
      [ids.label, null].sort(),
    );
    const ind = (
      await http({
        method: 'GET',
        url: '/studio/artist/revenue/statements?publisher=independent',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(ind).toHaveLength(1);

    const d = (
      await http({
        method: 'GET',
        url: `/studio/artist/revenue/statements/${ids.sa}`,
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(d).toMatchObject({
      period: '2026-11',
      amountUzs: 3_000_000,
      lines: [{ trackId: ids.indie, trackTitle: 'indie', countedStreams: 300, shareBps: 10000 }],
    });
    const csv = await http({
      method: 'GET',
      url: `/studio/artist/revenue/statements/${ids.sa}/csv`,
      headers: bearer(u.artist.at),
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-disposition']).toContain('attachment');
    expect(text(csv)).toContain('indie,300,10000,3000000.00');

    // Platforma ulushi: o'ziniki ko'rinadi, begonaniki yo'q
    const share = (mode: string, at: string, q = '') =>
      http({
        method: 'GET',
        url: `/studio/${mode}/revenue/platform-share${q}`,
        headers: bearer(at),
      });
    expect((await share('artist', u.artist.at)).json()).toEqual({ currentBps: 3000, upcoming: [] });
    expect((await share('label', u.labelOwner.at)).json()).toEqual({
      currentBps: 3000,
      upcoming: [],
    });
    expect((await share('artist', u.labelOwner.at, `?artistId=${ids.artist}`)).statusCode).toBe(
      404,
    );

    // Leybl a'zolari artist daromadini ko'rmaydi; leybl o'z hisobotini ko'radi
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/artist/revenue/statements?artistId=${ids.artist}`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/label/revenue/statements/${ids.sa}`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(404);
    const ll = (
      await http({
        method: 'GET',
        url: '/studio/label/revenue/statements',
        headers: bearer(u.labelViewer.at),
      })
    ).json();
    expect(ll).toEqual([
      expect.objectContaining({ id: ids.sl, netUzs: 9_000_000, labelId: ids.label }),
    ]);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/label/revenue/statements?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
  });

  it('rekvizitlar (shifrlangan, step-up), balans, chiqarib olish (payout_hold, minimal summa, balans)', async () => {
    expect(
      (
        await http({ method: 'GET', url: '/studio/payout/bank', headers: bearer(u.artist.at) })
      ).json(),
    ).toBeNull();
    const body = {
      holderName: 'Nilufar Karimova',
      bankName: 'Kapitalbank',
      account: '20208000900100200300',
      mfo: '01018',
    };
    const noStep = await http({
      method: 'PUT',
      url: '/studio/payout/bank',
      headers: bearer(u.artist.at),
      payload: body,
    });
    expect(noStep.json().code).toBe('STEP_UP_REQUIRED');
    await smsStepUp(app, http, P.artist, u.artist.at);
    const saved = await http({
      method: 'PUT',
      url: '/studio/payout/bank',
      headers: bearer(u.artist.at),
      payload: body,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      type: 'bank_account',
      accountMasked: '2020 •••• 0300',
      status: 'pending_verification',
      isDefault: true,
    });
    const row = await prisma.payoutAccount.findUniqueOrThrow({ where: { id: saved.json().id } });
    expect(row.detailsEnc).not.toContain('20208000900100200300');
    expect(
      JSON.parse(
        app.get(FieldEncryptionService).decrypt(row.detailsEnc, `payout_account:${row.id}`),
      ),
    ).toMatchObject({ accountNumber: '20208000900100200300', mfo: '01018' });
    expect(
      (
        await http({
          method: 'PUT',
          url: '/studio/payout/bank',
          headers: bearer(u.artist.at),
          payload: { ...body, account: '123' },
        })
      ).statusCode,
    ).toBe(400);
    // Leybl viewer — leybl rekvizitini o'zgartira olmaydi (owner kerak)
    await smsStepUp(app, http, P.labelViewer, u.labelViewer.at);
    expect(
      (
        await http({
          method: 'PUT',
          url: '/studio/payout/bank?mode=label',
          headers: bearer(u.labelViewer.at),
          payload: body,
        })
      ).statusCode,
    ).toBe(404);

    const bal = (
      await http({ method: 'GET', url: '/studio/payout/balance', headers: bearer(u.artist.at) })
    ).json();
    expect(bal).toEqual({
      availableUzs: 3_000_000,
      heldUzs: 0,
      pendingPayoutUzs: 0,
      minPayoutUzs: 100_000,
      currency: 'UZS',
    });

    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/payout/requests',
          headers: bearer(u.artist.at),
          payload: { amountUzs: 50_000 },
        })
      ).json().code,
    ).toBe('PAYOUT_BELOW_MINIMUM');
    // Rekvizit tekshiruvda — chiqarib bo'lmaydi; rad etilgan ham; moliya tasdiqlagach — mumkin
    const unverified = await http({
      method: 'POST',
      url: '/studio/payout/requests',
      headers: bearer(u.artist.at),
      payload: { amountUzs: 2_000_000 },
    });
    expect(unverified.statusCode).toBe(400);
    expect(unverified.json()).toMatchObject({
      code: 'PAYOUT_ACCOUNT_NOT_VERIFIED',
      details: { status: 'pending_verification' },
    });
    await prisma.payoutAccount.update({
      where: { id: saved.json().id },
      data: { status: 'rejected', rejectionReason: 'MFO mos emas' },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/payout/requests',
          headers: bearer(u.artist.at),
          payload: { amountUzs: 2_000_000 },
        })
      ).json().code,
    ).toBe('PAYOUT_ACCOUNT_NOT_VERIFIED');
    await prisma.payoutAccount.update({
      where: { id: saved.json().id },
      data: { status: 'disabled' },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/payout/requests',
          headers: bearer(u.artist.at),
          payload: { amountUzs: 2_000_000 },
        })
      ).json().code,
    ).toBe('PAYOUT_ACCOUNT_REQUIRED');
    await prisma.payoutAccount.update({
      where: { id: saved.json().id },
      data: { status: 'verified', rejectionReason: null },
    });
    expect(await prisma.ledgerEntry.count({ where: { type: 'payout_hold' } })).toBe(0);
    await flushRedis(); // yuqoridagi rad etilgan urinishlar so'rov limitini (5/soat) sarfladi
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/payout/requests',
          headers: bearer(u.artist.at),
          payload: { amountUzs: 5_000_000 },
        })
      ).json().code,
    ).toBe('INSUFFICIENT_BALANCE');
    const ok = await http({
      method: 'POST',
      url: '/studio/payout/requests',
      headers: bearer(u.artist.at),
      payload: { amountUzs: 2_000_000 },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({
      amountUzs: 2_000_000,
      status: 'pending',
      accountMasked: '2020 •••• 0300',
    });
    const hold = await prisma.ledgerEntry.findFirstOrThrow({
      where: { payoutRequestId: ok.json().id },
    });
    expect(hold).toMatchObject({ type: 'payout_hold', amountMinor: -200_000_000n });
    expect(
      (
        await http({ method: 'GET', url: '/studio/payout/balance', headers: bearer(u.artist.at) })
      ).json(),
    ).toMatchObject({ availableUzs: 1_000_000, pendingPayoutUzs: 2_000_000 });
    // Parallel so'rovlar balansni ikki marta sarflamaydi
    const par = await Promise.all(
      [1, 2].map(() =>
        http({
          method: 'POST',
          url: '/studio/payout/requests',
          headers: bearer(u.artist.at),
          payload: { amountUzs: 800_000 },
        }),
      ),
    );
    expect(par.map((r) => r.statusCode).sort()).toEqual([201, 400]);
    expect(
      (
        await http({ method: 'GET', url: '/studio/payout/requests', headers: bearer(u.artist.at) })
      ).json(),
    ).toHaveLength(2);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/payout/requests?artistId=${ids.artist}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(await prisma.auditLog.count({ where: { action: 'studio.payout.request' } })).toBe(2);
  });

  it("izohlar: ro'yxat, javob (artist nomidan), yashirish, mahkamlash, begona — 404", async () => {
    const c1 = await prisma.comment.create({
      data: { userId: u.fan.userId, trackId: ids.indie, body: "Zo'r qo'shiq!" },
    });
    const c2 = await prisma.comment.create({
      data: { userId: u.fan.userId, trackId: ids.lt, body: 'Yana!' },
    });
    const page = (
      await http({ method: 'GET', url: '/studio/artist/comments', headers: bearer(u.artist.at) })
    ).json();
    expect(page.items.map((c: { id: string }) => c.id).sort()).toEqual([c1.id, c2.id].sort());
    const r = await http({
      method: 'POST',
      url: `/studio/artist/comments/${c1.id}/reply`,
      headers: bearer(u.artist.at),
      payload: { body: 'Rahmat!' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: c1.id, reply: { body: 'Rahmat!' }, replyCount: 1 });
    expect((await prisma.comment.findFirstOrThrow({ where: { parentId: c1.id } })).asArtistId).toBe(
      ids.artist,
    );
    // Fan javob haqida bildirishnoma oladi (artist nomi bilan).
    const note = await prisma.notification.findFirstOrThrow({
      where: { userId: u.fan.userId, type: 'comment_reply' },
    });
    expect(note.data).toMatchObject({ parentId: c1.id, trackId: ids.indie });
    expect((note.params as { actorName?: string }).actorName).toBeTruthy();
    const unanswered = (
      await http({
        method: 'GET',
        url: '/studio/artist/comments?unanswered=true',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(unanswered.items.map((c: { id: string }) => c.id)).toEqual([c2.id]);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/comments/${c1.id}/moderate`,
          headers: bearer(u.artist.at),
          payload: { action: 'pin' },
        })
      ).json().isPinned,
    ).toBe(true);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/comments/${c2.id}/moderate`,
          headers: bearer(u.artist.at),
          payload: { action: 'hide' },
        })
      ).json().status,
    ).toBe('hidden');
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/comments/${c2.id}/moderate`,
          headers: bearer(u.artist.at),
          payload: { action: 'delete' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/comments/${c1.id}/reply`,
          headers: bearer(u.artist.at),
          payload: { body: '' },
        })
      ).statusCode,
    ).toBe(400);
    // Leybl xodimi artist nomidan javob bera olmaydi; begona — 404
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/comments/${c1.id}/reply?artistId=${ids.artist}`,
          headers: bearer(u.labelOwner.at),
          payload: { body: 'x' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/artist/comments?artistId=${ids.artist}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    // Moderator o'chirgan izoh
    await prisma.comment.update({ where: { id: c2.id }, data: { status: 'removed' } });
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/comments/${c2.id}/moderate`,
          headers: bearer(u.artist.at),
          payload: { action: 'unhide' },
        })
      ).json().code,
    ).toBe('COMMENT_NOT_MODERATABLE');
  });
  it("leybl daromadi san'atkorlar kesimida: gross = leybl + san'atkor ulushi, davr filtri, izolyatsiya", async () => {
    // Ikkinchi san'atkor: leybl treki 70/30 (leybl / san'atkor) — o'sha hisob-kitobdagi artist hisobotida san'atkor ulushi.
    const sh = await prisma.artist.create({ data: { slug: 'shoxrux', name: 'Shoxrux' } });
    await prisma.labelArtist.create({ data: { labelId: ids.label, artistId: sh.id } });
    const t2 = await prisma.track.create({
      data: {
        slug: 'sh-track',
        title: 'sh-track',
        status: 'published',
        durationMs: 200_000,
        rightsHolderType: 'label',
        ownerLabelId: ids.label,
        artists: { create: { artistId: sh.id, role: 'primary' } },
      },
    });
    const sl = await prisma.royaltyStatement.findUniqueOrThrow({ where: { id: ids.sl } });
    await prisma.royaltyStatementLine.create({
      data: {
        statementId: sl.id,
        trackId: t2.id,
        countedPlays: 500n,
        shareBps: 7000,
        amountMinor: 70_000_000n,
      },
    });
    const sa2 = await prisma.royaltyStatement.create({
      data: {
        runId: sl.runId,
        periodId: sl.periodId,
        holderType: 'artist',
        artistId: sh.id,
        countedPlays: 500n,
        amountMinor: 30_000_000n,
        status: 'final',
      },
    });
    await prisma.royaltyStatementLine.create({
      data: {
        statementId: sa2.id,
        trackId: t2.id,
        countedPlays: 500n,
        shareBps: 3000,
        amountMinor: 30_000_000n,
      },
    });
    // Oldingi davr (oktabr): faqat Nilufar treki.
    const oct = await prisma.royaltyPeriod.create({
      data: {
        periodStart: new Date('2026-10-01'),
        periodEnd: new Date('2026-10-31'),
        status: 'calculated',
      },
    });
    const run2 = await prisma.royaltyCalculationRun.create({
      data: {
        periodId: oct.id,
        runNumber: 1,
        status: 'approved',
        configSnapshot: {},
        inputsHash: 'y'.repeat(64),
        totalCountedPlays: 5_000n,
      },
    });
    await prisma.royaltyPeriod.update({
      where: { id: oct.id },
      data: { approvedRunId: run2.id, status: 'approved' },
    });
    const slOct = await prisma.royaltyStatement.create({
      data: {
        runId: run2.id,
        periodId: oct.id,
        holderType: 'label',
        labelId: ids.label,
        countedPlays: 200n,
        amountMinor: 20_000_000n,
        status: 'final',
      },
    });
    await prisma.royaltyStatementLine.create({
      data: {
        statementId: slOct.id,
        trackId: ids.lt,
        countedPlays: 200n,
        amountMinor: 20_000_000n,
      },
    });

    const nov = (
      await http({
        method: 'GET',
        url: '/studio/label/revenue/artists?period=2026-11',
        headers: bearer(u.labelViewer.at),
      })
    ).json();
    expect(nov.period).toBe('2026-11');
    expect(nov.periods).toEqual(['2026-11', '2026-10']);
    expect(nov.rows).toEqual([
      {
        artistId: ids.artist,
        artistName: 'Nilufar',
        countedStreams: 1000,
        grossUzs: 9_000_000,
        labelShareUzs: 9_000_000,
        artistShareUzs: 0,
      },
      {
        artistId: sh.id,
        artistName: 'Shoxrux',
        countedStreams: 500,
        grossUzs: 1_000_000,
        labelShareUzs: 700_000,
        artistShareUzs: 300_000,
      },
    ]);
    expect(nov.totals).toEqual({
      countedStreams: 1500,
      grossUzs: 10_000_000,
      labelShareUzs: 9_700_000,
      artistShareUzs: 300_000,
    });

    const all = (
      await http({
        method: 'GET',
        url: '/studio/label/revenue/artists',
        headers: bearer(u.labelOwner.at),
      })
    ).json();
    expect(all.period).toBeNull();
    expect(all.rows.find((r: { artistId: string }) => r.artistId === ids.artist)).toMatchObject({
      countedStreams: 1200,
      labelShareUzs: 9_200_000,
    });
    const one = (
      await http({
        method: 'GET',
        url: `/studio/label/revenue/artists?artistId=${sh.id}`,
        headers: bearer(u.labelOwner.at),
      })
    ).json();
    expect(one.rows.map((r: { artistId: string }) => r.artistId)).toEqual([sh.id]);
    const none = (
      await http({
        method: 'GET',
        url: '/studio/label/revenue/artists?period=2025-01',
        headers: bearer(u.labelOwner.at),
      })
    ).json();
    expect(none).toEqual({
      period: '2025-01',
      periods: ['2026-11', '2026-10'],
      rows: [],
      totals: { countedStreams: 0, grossUzs: 0, labelShareUzs: 0, artistShareUzs: 0 },
    });

    expect(
      (
        await http({
          method: 'GET',
          url: '/studio/label/revenue/artists?period=2026-13',
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/label/revenue/artists?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: '/studio/label/revenue/artists',
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(404);
  });
});
