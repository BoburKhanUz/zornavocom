/**
 * Royalti oqimi (e2e): davr → kirim → run (inline) → determinizm (qayta run, verify) → to'rt ko'z tasdiq →
 * ledger (royalty + escrow) → hold release → to'lov eksporti (to'rt ko'z) → CSV → to'landi. Ruxsatlar va IDOR.
 */
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { JOBS, QUEUES } from '@zornavo/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { QueueProducer } from '../src/queues/queue-producer.service';
import { addMonths } from '../src/royalty/royalty-calc';
import { tashkentMonth, tashkentMonthRange } from '../src/royalty/royalty-rules';
import { SettingsService } from '../src/settings/settings.service';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("Royalti: hisob → tasdiq → ledger → to'lov", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  const month = addMonths(tashkentMonth(new Date()), -1); // o'tgan oy
  const range = tashkentMonthRange(month);
  const at = (day: number, hour = 12) =>
    new Date(range.start.getTime() + (day * 24 + hour) * 3600_000);
  let calcAdmin: TestAdmin;
  let approver: TestAdmin;
  let staffNoPerm: TestAdmin;
  let user: { userId: string; at: string };
  const ids = { a1: '', a2: '', l1: '', t1: '', t2: '', t3: '' };
  let periodId = '';
  let run1 = '';
  let run2 = '';
  let holdId = '';

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await prisma.$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('play_events', 3, 1)`);
    calcAdmin = await h.makeAdmin(
      '+998903100001',
      'royalty.read',
      'royalty.calculate',
      'payouts.execute',
    );
    approver = await h.makeAdmin(
      '+998903100002',
      'royalty.read',
      'royalty.approve',
      'payouts.execute',
    );
    staffNoPerm = await h.makeAdmin('+998903100003', 'dashboard.view');
    user = await h.makeUser('+998903100004');

    const a1 = await prisma.artist.create({
      data: { slug: `a1-${Date.now()}`, name: 'Artist Bir' },
    });
    const a2 = await prisma.artist.create({
      data: { slug: `a2-${Date.now()}`, name: 'Artist Ikki' },
    });
    const l1 = await prisma.label.create({ data: { slug: `l1-${Date.now()}`, name: 'Leybl Bir' } });
    const mk = (
      title: string,
      data: { rightsHolderType: 'artist' | 'label'; ownerArtistId?: string; ownerLabelId?: string },
    ) =>
      prisma.track.create({
        data: {
          slug: `${title}-${Date.now()}`,
          title,
          durationMs: 180_000,
          status: 'published',
          ...data,
        },
      });
    const t1 = await mk('trek-bir', { rightsHolderType: 'artist', ownerArtistId: a1.id });
    const t2 = await mk('trek-ikki', { rightsHolderType: 'label', ownerLabelId: l1.id });
    const t3 = await mk('trek-uch', { rightsHolderType: 'artist', ownerArtistId: a2.id });
    Object.assign(ids, { a1: a1.id, a2: a2.id, l1: l1.id, t1: t1.id, t2: t2.id, t3: t3.id });
    // t2: ko'p egali split (leybl 60%, artist 40%) — davrdan oldin boshlangan.
    const from = new Date(range.start.getTime() - 30 * 86400_000);
    await prisma.trackRightsSplit.create({
      data: {
        trackId: t2.id,
        holderType: 'label',
        labelId: l1.id,
        shareBps: 6000,
        validFrom: from,
      },
    });
    await prisma.trackRightsSplit.create({
      data: {
        trackId: t2.id,
        holderType: 'artist',
        artistId: a2.id,
        shareBps: 4000,
        validFrom: from,
      },
    });

    const fraudUser = randomUUID();
    await prisma.fraudFlag.create({
      data: { targetType: 'user', targetId: fraudUser, rule: 'bot_ua', excludeFromRoyalty: true },
    });
    const play = (
      trackId: string,
      holderType: 'artist' | 'label',
      holderId: string,
      day: number,
      opts: { ms?: number; counted?: boolean; userId?: string } = {},
    ) =>
      prisma.$executeRaw`INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, rights_holder_type, rights_holder_id, duration_listened_ms, track_duration_ms, counted, received_at)
        VALUES (${at(day)}, ${randomUUID()}::uuid, ${opts.userId ?? randomUUID()}::uuid, ${trackId}::uuid, ${holderType}::"RightsHolderType", ${holderId}::uuid, ${opts.ms ?? 60_000}, 180000, ${opts.counted ?? true}, ${at(day, 13)})`;
    for (let d = 1; d <= 6; d++) await play(t1.id, 'artist', a1.id, d);
    await play(t1.id, 'artist', a1.id, 7, { ms: 10_000, counted: false }); // qisqa
    await play(t1.id, 'artist', a1.id, 8, { ms: 25_000 }); // counted, lekin min_play_seconds'dan kam (snapshot qoidasi)
    await play(t1.id, 'artist', a1.id, 9, { userId: fraudUser }); // fraud — chiqariladi
    for (let d = 1; d <= 3; d++) await play(t2.id, 'label', l1.id, d);
    await play(t3.id, 'artist', a2.id, 10); // hold oynasida
  });

  after(async () => {
    await app.close();
  });

  it('ruxsatsiz: oddiy foydalanuvchi va royalti ruxsatisiz xodim — 403', async () => {
    expect(
      (await http({ method: 'GET', url: '/admin/royalties', headers: bearer(user.at) })).statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/royalties', headers: bearer(staffNoPerm.at) }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/royalties/periods',
          headers: bearer(approver.at),
          payload: { month: month.slice(0, 7) },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('davr ochish: validatsiya, kelajak oyi rad, idempotent', async () => {
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/royalties/periods',
          headers: bearer(calcAdmin.at),
          payload: { month: '2026-13' },
        })
      ).statusCode,
    ).toBe(400);
    const future = addMonths(tashkentMonth(new Date()), 2).slice(0, 7);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/royalties/periods',
          headers: bearer(calcAdmin.at),
          payload: { month: future },
        })
      ).json().code,
    ).toBe('PERIOD_IN_FUTURE');
    const r = await http({
      method: 'POST',
      url: '/admin/royalties/periods',
      headers: bearer(calcAdmin.at),
      payload: { month: month.slice(0, 7) },
    });
    expect(r.statusCode).toBe(201);
    periodId = r.json().id;
    expect(r.json()).toMatchObject({
      month: month.slice(0, 7),
      status: 'open',
      runs: [],
      rangeStart: range.start.toISOString(),
    });
    const again = await http({
      method: 'POST',
      url: '/admin/royalties/periods',
      headers: bearer(calcAdmin.at),
      payload: { month: month.slice(0, 7) },
    });
    expect(again.json().id).toBe(periodId);
  });

  it('kirim (step-up) va hold yaratish (royalty.approve)', async () => {
    const bad = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/revenue-inputs`,
      headers: bearer(calcAdmin.at),
      payload: { source: 'ads', description: 'x', grossMinor: '-5' },
    });
    expect(bad.statusCode).toBe(400);
    await h.expireStepUp(calcAdmin);
    const noStep = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/revenue-inputs`,
      headers: bearer(calcAdmin.at),
      payload: { source: 'ads', description: 'Reklama', grossMinor: '100000000' },
    });
    expect(noStep.json().code).toBe('STEP_UP_REQUIRED');
    await h.stepUp(calcAdmin);
    const ok = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/revenue-inputs`,
      headers: bearer(calcAdmin.at),
      payload: { source: 'ads', description: 'Reklama', grossMinor: '100000000' },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ source: 'ads', grossMinor: '100000000', fxRate: '1' });

    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/royalties/holds',
          headers: bearer(calcAdmin.at),
          payload: {
            trackId: ids.t3,
            validFrom: range.start.toISOString(),
            reason: 'Mualliflik nizosi',
          },
        })
      ).statusCode,
    ).toBe(403);
    const hold = await http({
      method: 'POST',
      url: '/admin/royalties/holds',
      headers: bearer(approver.at),
      payload: {
        trackId: ids.t3,
        validFrom: range.start.toISOString(),
        reason: 'Mualliflik nizosi',
      },
    });
    expect(hold.statusCode).toBe(201);
    holdId = hold.json().id;
  });

  it('run: pro-rata, split, hold escrow, fraud/qisqa chiqarilgan', async () => {
    const r = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/runs`,
      headers: bearer(calcAdmin.at),
      payload: { inline: true },
    });
    expect(r.statusCode).toBe(201);
    run1 = r.json().id;
    expect(r.json()).toMatchObject({
      status: 'completed',
      runNumber: 1,
      netRevenueMinor: '100000000',
      platformShareMinor: '30000000',
      poolMinor: '70000000',
      totalCountedPlays: 9,
      totalHeldPlays: 1,
      roundingRemainderMinor: '0',
      statementCount: 3,
      config: { platformShareBps: 3000, minPlaySeconds: 30 },
    });
    const d = (
      await http({
        method: 'GET',
        url: `/admin/royalties/runs/${run1}`,
        headers: bearer(calcAdmin.at),
      })
    ).json();
    const by = Object.fromEntries(
      d.statements.map(
        (s: { holderName: string; amountMinor: string; heldAmountMinor: string }) => [
          s.holderName,
          [s.amountMinor, s.heldAmountMinor],
        ],
      ),
    );
    expect(by).toEqual({
      'Artist Bir': ['42000000', '0'],
      'Artist Ikki': ['8400000', '7000000'],
      'Leybl Bir': ['12600000', '0'],
    });
    const t1 = d.tracks.find((t: { trackId: string }) => t.trackId === ids.t1);
    expect(t1).toMatchObject({ countedPlays: 6, excludedPlays: 3, amountMinor: '42000000' });
    const a2 = d.statements.find((s: { holderName: string }) => s.holderName === 'Artist Ikki');
    const st = (
      await http({
        method: 'GET',
        url: `/admin/royalties/statements/${a2.id}`,
        headers: bearer(calcAdmin.at),
      })
    ).json();
    expect(
      st.lines
        .map(
          (l: {
            trackTitle: string;
            shareBps: number;
            amountMinor: string;
            heldAmountMinor: string;
          }) => [l.trackTitle, l.shareBps, l.amountMinor, l.heldAmountMinor],
        )
        .sort(),
    ).toEqual([
      ['trek-ikki', 4000, '8400000', '0'],
      ['trek-uch', 10000, '0', '7000000'],
    ]);
    // Admin UI resurslari
    const list = (
      await http({ method: 'GET', url: '/admin/royalties', headers: bearer(calcAdmin.at) })
    ).json();
    expect(list[0]).toMatchObject({
      id: periodId,
      poolUzs: 700000,
      countedStreams: 10,
      excludedStreams: 3,
      status: 'calculated',
      platformSharePercent: 30,
    });
    const payees = (
      await http({ method: 'GET', url: '/admin/payees', headers: bearer(calcAdmin.at) })
    ).json();
    expect(payees[0]).toMatchObject({ name: 'Artist Bir', amountUzs: 420000, streams: 6 });
  });

  it('determinizm: qayta run bir xil xesh va natija; oldingi run eskiradi; verify mos', async () => {
    const r = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/runs`,
      headers: bearer(calcAdmin.at),
      payload: { inline: true },
    });
    run2 = r.json().id;
    const [a, b] = await Promise.all(
      [run1, run2].map((id) =>
        http({
          method: 'GET',
          url: `/admin/royalties/runs/${id}`,
          headers: bearer(calcAdmin.at),
        }).then((x) => x.json()),
      ),
    );
    expect(b.inputsHash).toBe(a.inputsHash);
    const strip = (x: { statements: Array<Record<string, unknown>>; tracks: unknown[] }) => ({
      s: x.statements.map(({ id: _i, runId: _r, ...rest }) => rest),
      t: x.tracks,
    });
    expect(strip(b)).toEqual(strip(a));
    expect(a.status).toBe('superseded');
    const v = (
      await http({
        method: 'POST',
        url: `/admin/royalties/runs/${run2}/verify`,
        headers: bearer(calcAdmin.at),
      })
    ).json();
    expect(v).toMatchObject({ inputsMatch: true, resultMatch: true });
  });

  it("to'rt ko'z: o'zi tasdiqlay olmaydi, ruxsatsiz xodim ko'rmaydi, boshqa admin tasdiqlaydi → ledger", async () => {
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/runs/${run1}/request-approval`,
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).json().code,
    ).toBe('RUN_NOT_COMPLETED');
    const req = await http({
      method: 'POST',
      url: `/admin/royalties/runs/${run2}/request-approval`,
      headers: bearer(calcAdmin.at),
      payload: { reason: 'Oylik' },
    });
    expect(req.statusCode).toBe(201);
    const apr = req.json();
    expect(apr).toMatchObject({ action: 'royalties.approve', status: 'pending', entityId: run2 });
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/runs/${run2}/request-approval`,
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).json().code,
    ).toBe('APPROVAL_DUPLICATE');
    // Ruxsatsiz xodim: ro'yxatda ko'rinmaydi, tasdiqlash — 403 (yagona registr: handler.approvePermission).
    const staffList = (
      await http({
        method: 'GET',
        url: '/admin/approval-requests',
        headers: bearer(staffNoPerm.at),
      })
    ).json();
    expect(staffList).toEqual([]);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${apr.id}/approve`,
          headers: bearer(staffNoPerm.at),
        })
      ).statusCode,
    ).toBe(403);
    // So'rovchi o'zi tasdiqlay olmaydi — 403 FOUR_EYES_SELF
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${apr.id}/approve`,
          headers: bearer(calcAdmin.at),
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    // Umumiy endpoint orqali royalti so'rovi yaratib bo'lmaydi (faqat maxsus endpoint biznes holatini tekshiradi)
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/approval-requests',
          headers: bearer(calcAdmin.at),
          payload: { action: 'royalties.approve', payload: {}, reason: 'test' },
        })
      ).json().code,
    ).toBe('APPROVAL_ACTION_UNSUPPORTED');
    const list = (
      await http({
        method: 'GET',
        url: '/admin/approval-requests?status=pending',
        headers: bearer(approver.at),
      })
    ).json();
    expect(list.map((x: { id: string }) => x.id)).toContain(apr.id);
    expect(list.find((x: { id: string }) => x.id === apr.id).summary).toContain('run #2');
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${apr.id}/approve`,
      headers: bearer(approver.at),
      payload: { note: 'ok' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe('executed');
    const entries = await prisma.ledgerEntry.findMany({
      where: { statement: { runId: run2 } },
      orderBy: { amountMinor: 'desc' },
    });
    expect(entries.map((e) => [e.type, e.amountMinor.toString()])).toEqual([
      ['royalty', '42000000'],
      ['royalty', '12600000'],
      ['royalty', '8400000'],
      ['royalty_hold', '7000000'],
    ]);
    expect(entries.find((e) => e.type === 'royalty_hold')!.royaltyHoldId).toBe(holdId);
    const period = (
      await http({
        method: 'GET',
        url: `/admin/royalties/periods/${periodId}`,
        headers: bearer(approver.at),
      })
    ).json();
    expect(period).toMatchObject({
      status: 'approved',
      approvedRunId: run2,
      approvedById: approver.userId,
      pendingApprovalId: null,
    });
    // Takror tasdiq va tasdiqlangan davrni qayta hisoblash — rad
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${apr.id}/approve`,
          headers: bearer(approver.at),
        })
      ).json().code,
    ).toBe('APPROVAL_NOT_PENDING');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/periods/${periodId}/runs`,
          headers: bearer(calcAdmin.at),
          payload: { inline: true },
        })
      ).json().code,
    ).toBe('PERIOD_LOCKED');
    // Ledger idempotent: qayta yozish urinishi dublikat yaratmaydi (unikal indeks).
    const st = await prisma.royaltyStatement.findFirstOrThrow({
      where: { runId: run2, artistId: ids.a1 },
    });
    await expect(
      prisma.ledgerEntry.create({
        data: {
          holderType: 'artist',
          artistId: ids.a1,
          type: 'royalty',
          amountMinor: 1n,
          statementId: st.id,
        },
      }),
    ).rejects.toThrow();
  });

  it('hold release: escrow → mavjud balans; ikkinchi marta — 409', async () => {
    const r = await http({
      method: 'POST',
      url: `/admin/royalties/holds/${holdId}/resolve`,
      headers: bearer(approver.at),
      payload: { resolution: 'released' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().entries).toBe(1);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/holds/${holdId}/resolve`,
          headers: bearer(approver.at),
          payload: { resolution: 'forfeited' },
        })
      ).json().code,
    ).toBe('HOLD_ALREADY_RESOLVED');
    const bal = (
      await http({ method: 'GET', url: '/admin/royalties/balances', headers: bearer(calcAdmin.at) })
    ).json();
    expect(bal.find((b: { holderId: string }) => b.holderId === ids.a2)).toMatchObject({
      availableMinor: '15400000',
      heldMinor: '0',
    });
  });

  it("to'lov: eksport to'rt ko'z bilan, CSV (to'liq rekvizit), to'landi → ledger payout, idempotent", async () => {
    await app.get(SettingsService).set('payout_min_amount_minor', 10_000_000);
    const acc = await prisma.payoutAccount.create({
      data: {
        holderType: 'artist',
        artistId: ids.a1,
        type: 'bank_account',
        detailsEnc: 'x',
        displayMask: '2020 8000 •••• 0001',
        holderName: 'Artist Bir',
        bankName: 'Kapitalbank',
        isDefault: true,
        status: 'verified',
      },
    });
    await prisma.payoutAccount.update({
      where: { id: acc.id },
      data: {
        detailsEnc: app
          .get(FieldEncryptionService)
          .encryptJson(
            { accountNumber: '20208000900100000001', mfo: '01018' },
            `payout_account:${acc.id}`,
          ),
      },
    }); // studio bilan bir xil kontekst (SEC2-L05)
    const req = await http({
      method: 'POST',
      url: '/admin/royalties/payouts/request-export',
      headers: bearer(calcAdmin.at),
      payload: {},
    });
    expect(req.statusCode).toBe(201);
    const aprId = req.json().id;
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/royalties/payout-batches/${aprId}/csv`,
          headers: bearer(calcAdmin.at),
        })
      ).json().code,
    ).toBe('EXPORT_NOT_APPROVED');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${aprId}/approve`,
          headers: bearer(calcAdmin.at),
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${aprId}/approve`,
          headers: bearer(approver.at),
        })
      ).json().status,
    ).toBe('executed');
    const batch = (
      await http({
        method: 'GET',
        url: `/admin/royalties/payout-batches/${aprId}`,
        headers: bearer(calcAdmin.at),
      })
    ).json();
    // A1: 42 000 000 (hisob bor) → to'lov; A2 va L1 — rekvizit yo'q → skipped.
    expect(batch.payouts).toEqual([
      expect.objectContaining({
        holderName: 'Artist Bir',
        amountMinor: '42000000',
        status: 'processing',
        accountMask: '2020 8000 •••• 0001',
      }),
    ]);
    expect(batch.skipped.map((s: { reason: string }) => s.reason)).toEqual([
      'NO_VERIFIED_ACCOUNT',
      'NO_VERIFIED_ACCOUNT',
    ]);
    await h.expireStepUp(calcAdmin);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/royalties/payout-batches/${aprId}/csv`,
          headers: bearer(calcAdmin.at),
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    await h.stepUp(calcAdmin);
    const csv = await http({
      method: 'GET',
      url: `/admin/royalties/payout-batches/${aprId}/csv`,
      headers: bearer(calcAdmin.at),
    });
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers['content-type'])).toContain('text/csv');
    const body = (csv as unknown as { body: string }).body;
    expect(body).toContain('20208000900100000001');
    expect(body).toContain('420000.00');
    // @Audit interceptor yozuvni javobdan keyin (fire-and-forget) yozadi — qisqa kutish.
    for (
      let i = 0;
      i < 20 &&
      (await prisma.auditLog.count({
        where: { action: 'payouts.export.download', entityId: aprId },
      })) === 0;
      i++
    )
      await new Promise((r) => setTimeout(r, 50));
    expect(
      await prisma.auditLog.count({
        where: { action: 'payouts.export.download', entityId: aprId },
      }),
    ).toBe(1);
    // Takroriy eksport: jarayondagi to'lov qayta kiritilmaydi
    const bal = (
      await http({ method: 'GET', url: '/admin/royalties/balances', headers: bearer(calcAdmin.at) })
    ).json();
    expect(bal.find((b: { holderId: string }) => b.holderId === ids.a1)).toMatchObject({
      availableMinor: '42000000',
      inFlightMinor: '42000000',
    });
    const paid = await http({
      method: 'POST',
      url: `/admin/royalties/payout-batches/${aprId}/mark-paid`,
      headers: bearer(calcAdmin.at),
      payload: { externalRef: 'PP-0001' },
    });
    expect(paid.json()).toEqual({ paid: 1 });
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/payout-batches/${aprId}/mark-paid`,
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).json(),
    ).toEqual({ paid: 0 });
    const ledger = await prisma.ledgerEntry.findMany({
      where: { artistId: ids.a1, type: 'payout' },
    });
    expect(ledger.map((e) => e.amountMinor.toString())).toEqual(['-42000000']);
    const after = (
      await http({ method: 'GET', url: '/admin/royalties/balances', headers: bearer(calcAdmin.at) })
    ).json();
    expect(after.find((b: { holderId: string }) => b.holderId === ids.a1)).toMatchObject({
      availableMinor: '0',
      inFlightMinor: '0',
    });
  });

  it('SEC2-N10: rekvizit tekshiruvi — tasdiqlanmagan hisob eksportga tushmaydi, tasdiqdan keyin tushadi', async () => {
    // A2 (balans 15 400 000) — studio kabi pending_verification rekvizit (studio bilan bir xil shifr konteksti)
    const owner = await h.makeUser('+998903100009');
    await prisma.artistMember.create({
      data: { artistId: ids.a2, userId: owner.userId, role: 'owner' },
    });
    const acc = await prisma.payoutAccount.create({
      data: {
        holderType: 'artist',
        artistId: ids.a2,
        type: 'bank_account',
        detailsEnc: 'x',
        displayMask: '2020 8000 •••• 0002',
        holderName: 'Artist Ikki',
        bankName: 'Ipoteka',
        isDefault: true,
        status: 'pending_verification',
        createdByUserId: owner.userId,
      },
    });
    await prisma.payoutAccount.update({
      where: { id: acc.id },
      data: {
        detailsEnc: app
          .get(FieldEncryptionService)
          .encryptJson(
            { accountNumber: '20208000900100000002', mfo: '00873' },
            `payout_account:${acc.id}`,
          ),
      },
    });
    const exportOnce = async () => {
      const r = await http({
        method: 'POST',
        url: '/admin/royalties/payouts/request-export',
        headers: bearer(calcAdmin.at),
        payload: {},
      });
      expect(r.statusCode).toBe(201);
      expect(
        (
          await http({
            method: 'POST',
            url: `/admin/approval-requests/${r.json().id}/approve`,
            headers: bearer(approver.at),
          })
        ).json().status,
      ).toBe('executed');
      return (
        await http({
          method: 'GET',
          url: `/admin/royalties/payout-batches/${r.json().id}`,
          headers: bearer(calcAdmin.at),
        })
      ).json();
    };
    await h.stepUp(calcAdmin);
    const before = await exportOnce();
    expect(
      before.payouts.find((p: { holderName: string }) => p.holderName === 'Artist Ikki'),
    ).toBeUndefined();
    expect(before.skipped.map((x: { reason: string }) => x.reason)).toContain(
      'NO_VERIFIED_ACCOUNT',
    );

    // Ro'yxat: ruxsatsiz — 403; payouts.execute — pending ro'yxatda
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/payout-accounts',
          headers: bearer(staffNoPerm.at),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/payout-accounts', headers: bearer(user.at) }))
        .statusCode,
    ).toBe(403);
    const list = await http({
      method: 'GET',
      url: '/admin/payout-accounts?status=pending_verification',
      headers: bearer(calcAdmin.at),
    });
    expect(list.json()).toEqual([
      expect.objectContaining({
        id: acc.id,
        holderDisplayName: 'Artist Ikki',
        status: 'pending_verification',
        accountMasked: '2020 8000 •••• 0002',
      }),
    ]);
    expect(JSON.stringify(list.json())).not.toContain('20208000900100000002');
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/payout-accounts?status=bogus',
          headers: bearer(calcAdmin.at),
        })
      ).statusCode,
    ).toBe(400);
    // To'liq rekvizit — step-up talab qiladi, audit
    await h.expireStepUp(calcAdmin);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/payout-accounts/${acc.id}/details`,
          headers: bearer(calcAdmin.at),
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/payout-accounts/${acc.id}/verify`,
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    await h.stepUp(calcAdmin);
    const det = await http({
      method: 'GET',
      url: `/admin/payout-accounts/${acc.id}/details`,
      headers: bearer(calcAdmin.at),
    });
    expect(det.json()).toMatchObject({
      id: acc.id,
      accountNumber: '20208000900100000002',
      mfo: '00873',
    });
    // Validatsiya, noma'lum ID
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/payout-accounts/${acc.id}/reject`,
          headers: bearer(calcAdmin.at),
          payload: { reason: '' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/payout-accounts/${randomUUID()}/verify`,
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/payout-accounts/not-a-uuid/verify',
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    // Tasdiqlash → audit; takror — 409
    const ok = await http({
      method: 'POST',
      url: `/admin/payout-accounts/${acc.id}/verify`,
      headers: bearer(calcAdmin.at),
      payload: { note: 'Hujjat bilan solishtirildi' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      id: acc.id,
      status: 'verified',
      verifiedById: calcAdmin.userId,
      rejectionReason: null,
    });
    // Egasiga bildirishnoma (payout turi, idempotent kalit bilan)
    const verifiedN = await prisma.notification.findMany({
      where: { userId: owner.userId, titleKey: 'notifications.payout_account_verified' },
    });
    expect(verifiedN).toEqual([
      expect.objectContaining({
        type: 'payout',
        params: expect.objectContaining({ account: '2020 8000 •••• 0002' }),
      }),
    ]);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/payout-accounts/${acc.id}/reject`,
          headers: bearer(calcAdmin.at),
          payload: { reason: 'kech' },
        })
      ).json().code,
    ).toBe('PAYOUT_ACCOUNT_NOT_PENDING');
    expect(
      await prisma.auditLog.count({
        where: { action: 'payout_account.verify', entityId: acc.id, actorUserId: calcAdmin.userId },
      }),
    ).toBe(1);
    for (
      let i = 0;
      i < 20 &&
      (await prisma.auditLog.count({
        where: { action: 'payout_account.details.view', entityId: acc.id },
      })) === 0;
      i++
    )
      await new Promise((r) => setTimeout(r, 50));
    expect(
      await prisma.auditLog.count({
        where: { action: 'payout_account.details.view', entityId: acc.id },
      }),
    ).toBe(1);

    // Endi eksportda A2 bor
    await h.stepUp(calcAdmin);
    const afterVerify = await exportOnce();
    expect(afterVerify.payouts).toEqual([
      expect.objectContaining({
        holderName: 'Artist Ikki',
        amountMinor: '15400000',
        accountMask: '2020 8000 •••• 0002',
      }),
    ]);

    // Rad etish oqimi: yangi rekvizit (studio almashtiradi) → rad → eksportga tushmaydi
    const acc2 = await prisma.payoutAccount.create({
      data: {
        holderType: 'label',
        labelId: ids.l1,
        type: 'card',
        detailsEnc: 'x',
        displayMask: '8600 •••• 0003',
        holderName: 'Leybl Bir',
        isDefault: true,
        status: 'pending_verification',
      },
    });
    const labelOwner = await h.makeUser('+998903100019');
    const labelManager = await h.makeUser('+998903100029');
    await prisma.labelMember.create({
      data: { labelId: ids.l1, userId: labelOwner.userId, role: 'owner' },
    });
    await prisma.labelMember.create({
      data: { labelId: ids.l1, userId: labelManager.userId, role: 'manager' },
    });
    const rej = await http({
      method: 'POST',
      url: `/admin/payout-accounts/${acc2.id}/reject`,
      headers: bearer(calcAdmin.at),
      payload: { reason: 'Ism mos emas' },
    });
    expect(rej.json()).toMatchObject({ status: 'rejected', rejectionReason: 'Ism mos emas' });
    expect(
      (await prisma.payoutAccount.findUniqueOrThrow({ where: { id: acc2.id } })).rejectionReason,
    ).toBe('Ism mos emas');
    const rejN = await prisma.notification.findMany({
      where: {
        titleKey: 'notifications.payout_account_rejected',
        data: { path: ['payoutAccountId'], equals: acc2.id },
      },
    });
    // Faqat egaga (menejerga emas), sabab parametrda
    expect(rejN.map((n) => n.userId)).toEqual([labelOwner.userId]);
    expect(rejN[0].params).toMatchObject({ reason: 'Ism mos emas', account: '8600 •••• 0003' });
    const rejected = await http({
      method: 'GET',
      url: '/admin/payout-accounts?status=rejected',
      headers: bearer(calcAdmin.at),
    });
    expect(rejected.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: acc2.id, rejectionReason: 'Ism mos emas' }),
      ]),
    );
    // Egasi o'z inbox'ida ko'radi (GET /me/notifications)
    const inbox = await http({
      method: 'GET',
      url: '/me/notifications',
      headers: bearer(labelOwner.at),
    });
    expect(inbox.json().items).toEqual([
      expect.objectContaining({
        titleKey: 'notifications.payout_account_rejected',
        type: 'payout',
      }),
    ]);
    // O'z rekvizitini tasdiqlash taqiqlangan (yaratgan foydalanuvchi = xodim)
    const acc3 = await prisma.payoutAccount.create({
      data: {
        holderType: 'label',
        labelId: ids.l1,
        type: 'card',
        detailsEnc: 'x',
        displayMask: '8600 •••• 0004',
        holderName: 'Leybl Bir',
        isDefault: false,
        status: 'pending_verification',
        createdByUserId: calcAdmin.userId,
      },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/payout-accounts/${acc3.id}/verify`,
          headers: bearer(calcAdmin.at),
          payload: {},
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
  });

  it("IDOR/validatsiya: noma'lum ID — 404, noto'g'ri UUID — 400, davr yopish", async () => {
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/royalties/statements/${randomUUID()}`,
          headers: bearer(calcAdmin.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/royalties/runs/not-a-uuid',
          headers: bearer(calcAdmin.at),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/periods/${periodId}/close`,
          headers: bearer(calcAdmin.at),
        })
      ).statusCode,
    ).toBe(403);
    const c = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/close`,
      headers: bearer(approver.at),
    });
    expect(c.json()).toMatchObject({ status: 'closed' });
  });

  it("navbat: inline bo'lmagan run — royalty navbatiga JOBS.royaltyExecuteRun { runId } (worker bajaradi)", async () => {
    const old = addMonths(month, -6).slice(0, 7);
    const p = await http({
      method: 'POST',
      url: '/admin/royalties/periods',
      headers: bearer(calcAdmin.at),
      payload: { month: old },
    });
    expect(p.statusCode).toBe(201);
    const r = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${p.json().id}/runs`,
      headers: bearer(calcAdmin.at),
      payload: {},
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().status).toBe('running');
    const job = await app.get(QueueProducer).getJob(QUEUES.royalty, `royalty-run-${r.json().id}`);
    expect(job?.name).toBe(JOBS.royaltyExecuteRun);
    expect(job?.data).toEqual({ runId: r.json().id });
    await app.get(QueueProducer).queue(QUEUES.royalty).obliterate({ force: true });
  });
});
