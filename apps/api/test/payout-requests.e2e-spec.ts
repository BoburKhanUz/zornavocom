/**
 * I-1 (ACCEPTANCE-REPORT): studio chiqarib olish so'rovlari admin navbati — hold → to'rt ko'z tasdiq → aniq summaga
 * to'lov → to'landi (hold yopiladi) | rad (hold qaytadi) | xato; paket eksporti bilan kelishuv (B30 ssenariysi), poyga.
 */
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { phoneLogin, smsStepUp } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("I-1: pul yechish so'rovlari (admin)", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  let fin1: TestAdmin;
  let fin2: TestAdmin;
  let fin3: TestAdmin;
  let memberAdmin: TestAdmin;
  let noPerm: TestAdmin;
  const P = { ownerA: '+998907390001', ownerB: '+998907390002' };
  const u: Record<string, { userId: string; at: string }> = {};
  const ids = { a: '', b: '', accA: '', accB: '' };

  const holderSum = async (artistId: string, types?: string[]) =>
    (
      await prisma.ledgerEntry.aggregate({
        where: { artistId, ...(types ? { type: { in: types as never } } : {}) },
        _sum: { amountMinor: true },
      })
    )._sum.amountMinor ?? 0n;
  const available = (artistId: string) =>
    holderSum(artistId, [
      'royalty',
      'royalty_release',
      'payout_hold',
      'payout_hold_reversal',
      'payout',
      'payout_reversal',
      'adjustment',
      'fee',
      'tax_withholding',
    ]);
  /** Ochiq hold'lar: har so'rov bo'yicha payout_hold + payout_hold_reversal yig'indisi (yopilganlarda 0). */
  const openHolds = async (artistId: string) => {
    const rows = await prisma.ledgerEntry.groupBy({
      by: ['payoutRequestId'],
      where: { artistId, type: { in: ['payout_hold', 'payout_hold_reversal'] } },
      _sum: { amountMinor: true },
    });
    return rows.filter((r) => (r._sum.amountMinor ?? 0n) !== 0n).map((r) => r.payoutRequestId);
  };
  const studioRequest = async (who: string, phone: string, amountUzs: number) => {
    await flushRedis();
    await smsStepUp(app, http, phone, u[who].at);
    const r = await http({
      method: 'POST',
      url: '/studio/payout/requests',
      headers: bearer(u[who].at),
      payload: { amountUzs },
    });
    expect({ status: r.statusCode, body: r.statusCode === 201 ? null : r.json() }).toEqual({
      status: 201,
      body: null,
    });
    return r.json().id as string;
  };
  const post = async (a: TestAdmin, url: string, payload: object = {}) => {
    await h.stepUp(a);
    return http({ method: 'POST', url, headers: bearer(a.at), payload });
  };
  const approveApproval = (a: TestAdmin, id: string) =>
    post(a, `/admin/approval-requests/${id}/approve`, {});

  const account = async (artistId: string, account: string) => {
    const id = randomUUID();
    const enc = app.get(FieldEncryptionService);
    await prisma.payoutAccount.create({
      data: {
        id,
        holderType: 'artist',
        artistId,
        type: 'bank_account',
        detailsEnc: enc.encryptJson(
          { accountNumber: account, mfo: '01018', bankName: 'Kapitalbank' },
          `payout_account:${id}`,
        ),
        displayMask: `${account.slice(0, 4)} •••• ${account.slice(-4)}`,
        holderName: 'Hisob egasi',
        bankName: 'Kapitalbank',
        isDefault: true,
        status: 'verified',
        verifiedAt: new Date(),
      },
    });
    return id;
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    fin1 = await h.makeAdmin('+998907390011', 'payouts.execute', 'royalty.read');
    fin2 = await h.makeAdmin('+998907390012', 'payouts.execute', 'royalty.read');
    fin3 = await h.makeAdmin('+998907390013', 'payouts.execute', 'royalty.read');
    memberAdmin = await h.makeAdmin('+998907390014', 'payouts.execute', 'royalty.read');
    noPerm = await h.makeAdmin('+998907390015', 'dashboard.view');
    for (const [k, phone] of Object.entries(P)) u[k] = await phoneLogin(app, http, phone);
    const a = await prisma.artist.create({ data: { slug: 'b30-artist', name: 'Sado B30' } });
    const b = await prisma.artist.create({ data: { slug: 'b-artist', name: 'Ikkinchi Artist' } });
    Object.assign(ids, { a: a.id, b: b.id });
    await prisma.artistMember.createMany({
      data: [
        { artistId: a.id, userId: u.ownerA.userId, role: 'owner' },
        { artistId: b.id, userId: u.ownerB.userId, role: 'owner' },
        { artistId: a.id, userId: memberAdmin.userId, role: 'manager' },
      ],
    });
    ids.accA = await account(a.id, '20208000900100200300');
    ids.accB = await account(b.id, '20208000900100200999');
    // B30: 704 797 so'm mavjud balans.
    await prisma.ledgerEntry.create({
      data: {
        holderType: 'artist',
        artistId: a.id,
        type: 'royalty',
        amountMinor: 70_479_700n,
        note: 'Royalti',
      },
    });
  });

  after(async () => {
    await app.close();
  });

  it("ruxsat: tinglovchi va payouts.execute'siz xodim 403; step-up'siz qaror STEP_UP_REQUIRED; validatsiya", async () => {
    expect(
      (await http({ method: 'GET', url: '/admin/payout-requests', headers: bearer(u.ownerA.at) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await http({ method: 'GET', url: '/admin/payout-requests', headers: bearer(noPerm.at) }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/payout-requests?status=nope',
          headers: bearer(fin1.at),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/payout-requests/${randomUUID()}`,
          headers: bearer(fin1.at),
        })
      ).statusCode,
    ).toBe(404);
    await h.expireStepUp(fin1);
    const r = await http({
      method: 'POST',
      url: `/admin/payout-requests/${randomUUID()}/reject`,
      headers: bearer(fin1.at),
      payload: { reason: 'Sabab bor' },
    });
    expect(r.json().code).toBe('STEP_UP_REQUIRED');
    expect(
      (await post(fin1, `/admin/payout-requests/${randomUUID()}/reject`, { reason: 'x' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await post(fin1, `/admin/payout-requests/${randomUUID()}/mark-paid`, { externalRef: '' }))
        .statusCode,
    ).toBe(400);
  });

  it("B30: so'rov 500 000 → paket faqat bo'sh 204 797 ni to'laydi → tasdiq aynan 500 000 → to'landi: hold qolmaydi, jami 704 797", async () => {
    const reqId = await studioRequest('ownerA', P.ownerA, 500_000);
    expect(await available(ids.a)).toBe(20_479_700n);
    expect(
      (
        await http({ method: 'GET', url: '/studio/payout/balance', headers: bearer(u.ownerA.at) })
      ).json(),
    ).toMatchObject({ availableUzs: 204_797, pendingPayoutUzs: 500_000 });

    const list = (
      await http({ method: 'GET', url: '/admin/payout-requests', headers: bearer(fin1.at) })
    ).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: reqId,
      holderName: 'Sado B30',
      amountMinor: '50000000',
      status: 'pending',
      account: { status: 'verified', current: true, accountMasked: '2020 •••• 0300' },
      pendingApproval: null,
    });
    const detail = (
      await http({
        method: 'GET',
        url: `/admin/payout-requests/${reqId}`,
        headers: bearer(fin1.at),
      })
    ).json();
    expect(detail.balance).toEqual({
      availableMinor: '20479700',
      heldMinor: '0',
      inFlightMinor: '0',
      openRequestsMinor: '50000000',
    });
    expect(detail.requestedBy.id).toBe(u.ownerA.userId);

    // Paket eksporti (to'rt ko'z): faqat bo'sh mablag' — hold'dagi 500 000 emas.
    const exp = await post(fin1, '/admin/royalties/payouts/request-export', { reason: 'Dekabr' });
    expect([200, 201, 202]).toContain(exp.statusCode);
    expect((await approveApproval(fin2, exp.json().id)).json().status).toBe('executed');
    const batchPayouts = await prisma.payout.findMany({ where: { artistId: ids.a } });
    expect(batchPayouts.map((p) => [p.amountMinor, p.payoutRequestId])).toEqual([
      [20_479_700n, null],
    ]);
    // Paket "jarayonda" — studio shu pulni qayta so'ray olmaydi.
    expect(
      (
        await http({ method: 'GET', url: '/studio/payout/balance', headers: bearer(u.ownerA.at) })
      ).json(),
    ).toMatchObject({ availableUzs: 0, pendingPayoutUzs: 704_797 });
    expect(
      (
        await post(fin1, `/admin/royalties/payout-batches/${exp.json().id}/mark-paid`, {
          externalRef: 'BATCH-1',
        })
      ).json(),
    ).toEqual({ paid: 1 });

    // So'rovni tasdiqlash: to'rt ko'z.
    const ap = await post(fin1, `/admin/payout-requests/${reqId}/approve`, { note: 'Tekshirildi' });
    expect(ap.statusCode).toBe(202);
    expect(ap.json().approvalRequest).toMatchObject({
      action: 'payouts.request',
      status: 'pending',
      entityId: reqId,
    });
    expect(ap.json().approvalRequest.summary).toContain('Sado B30');
    expect(ap.json().approvalRequest.summary).toContain('500 000');
    expect((await post(fin2, `/admin/payout-requests/${reqId}/approve`, {})).json().code).toBe(
      'APPROVAL_DUPLICATE',
    );
    const approvalId = ap.json().approvalRequest.id as string;
    expect((await approveApproval(fin1, approvalId)).json().code).toBe('FOUR_EYES_SELF');
    // Artist a'zosi bo'lgan xodim — tasdiqlay olmaydi va so'rov yarata olmaydi.
    expect((await approveApproval(memberAdmin, approvalId)).json().code).toBe('FOUR_EYES_SELF');
    expect(
      (
        await post(memberAdmin, `/admin/payout-requests/${reqId}/reject`, {
          reason: 'Sinov sababi',
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    expect(
      (
        await http({ method: 'GET', url: '/admin/payout-requests', headers: bearer(fin2.at) })
      ).json()[0].pendingApproval,
    ).toMatchObject({ id: approvalId, requestedBy: fin1.userId });
    const done = await approveApproval(fin2, approvalId);
    expect(done.json().status).toBe('executed');
    const pr = await prisma.payoutRequest.findUniqueOrThrow({
      where: { id: reqId },
      include: { payouts: true },
    });
    expect(pr).toMatchObject({ status: 'processing', reviewedById: fin2.userId });
    expect(pr.payouts.map((p) => [p.amountMinor, p.status])).toEqual([[50_000_000n, 'processing']]);

    // Keyingi paket: so'rovga bog'langan to'lov ham, hold ham qayta to'lanmaydi.
    const exp2 = await post(fin1, '/admin/royalties/payouts/request-export', {});
    await approveApproval(fin3, exp2.json().id);
    expect(await prisma.payout.count({ where: { artistId: ids.a } })).toBe(2);

    // To'landi: hold yopiladi (+X) va to'lov (−X).
    const paid = await post(fin2, `/admin/payout-requests/${reqId}/mark-paid`, {
      externalRef: 'PP-500',
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json()).toMatchObject({
      status: 'paid',
      payout: { status: 'paid', externalRef: 'PP-500' },
      balance: { availableMinor: '0', openRequestsMinor: '0' },
    });
    expect(
      (
        await post(fin2, `/admin/payout-requests/${reqId}/mark-paid`, { externalRef: 'PP-500' })
      ).json().code,
    ).toBe('PAYOUT_REQUEST_NOT_PROCESSING');
    expect(await available(ids.a)).toBe(0n);
    expect(await openHolds(ids.a)).toEqual([]);
    expect(await holderSum(ids.a, ['payout'])).toBe(-70_479_700n); // jami to'langan = 704 797 so'm, ikki marta emas
    const studio = (
      await http({ method: 'GET', url: '/studio/payout/requests', headers: bearer(u.ownerA.at) })
    ).json();
    expect(studio[0]).toMatchObject({ id: reqId, status: 'paid', paymentReference: 'PP-500' });
    expect(studio[0].paidAt).toBeTruthy();
    const notes = await prisma.notification.findMany({
      where: { userId: u.ownerA.userId },
      orderBy: { createdAt: 'asc' },
    });
    expect(notes.map((n) => n.titleKey)).toEqual([
      'notifications.payout_request_approved',
      'notifications.payout_request_paid',
    ]);
    expect(notes[1].params).toMatchObject({
      amount: 500_000,
      holder: 'Sado B30',
      reference: 'PP-500',
    });
    expect(
      await prisma.auditLog.count({
        where: { action: 'payout_request.mark_paid', entityId: reqId },
      }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({ where: { action: 'approval.execute', entityId: reqId } }),
    ).toBe(1);
  });

  it("rad etish: hold qaytadi, sabab studio'da, bildirishnoma; ochiq to'rt ko'z so'rovi yopiladi", async () => {
    // B balansi paket testlaridan keyin (aks holda paket uni to'lab yuborardi).
    await prisma.ledgerEntry.create({
      data: {
        holderType: 'artist',
        artistId: ids.b,
        type: 'royalty',
        amountMinor: 500_000_000n,
        note: 'Royalti',
      },
    });
    const reqId = await studioRequest('ownerB', P.ownerB, 1_500_000);
    expect(await available(ids.b)).toBe(350_000_000n);
    const ap = await post(fin1, `/admin/payout-requests/${reqId}/approve`, {});
    expect(ap.statusCode).toBe(202);
    const rej = await post(fin3, `/admin/payout-requests/${reqId}/reject`, {
      reason: 'Shartnoma muddati tugagan',
    });
    expect(rej.statusCode).toBe(200);
    expect(rej.json()).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Shartnoma muddati tugagan',
      reviewedBy: { id: fin3.userId },
      pendingApproval: null,
    });
    expect(await available(ids.b)).toBe(500_000_000n);
    expect(await openHolds(ids.b)).toEqual([]);
    // Rad etilgandan keyin ochiq tasdiq ijro etilmaydi.
    expect((await approveApproval(fin2, ap.json().approvalRequest.id)).json().code).toBe(
      'APPROVAL_NOT_PENDING',
    );
    expect(await prisma.payout.count({ where: { payoutRequestId: reqId } })).toBe(0);
    expect(
      (
        await post(fin3, `/admin/payout-requests/${reqId}/reject`, { reason: 'Yana bir marta' })
      ).json().code,
    ).toBe('PAYOUT_REQUEST_NOT_PENDING');
    expect((await post(fin1, `/admin/payout-requests/${reqId}/approve`, {})).json().code).toBe(
      'PAYOUT_REQUEST_NOT_PENDING',
    );
    const studio = (
      await http({ method: 'GET', url: '/studio/payout/requests', headers: bearer(u.ownerB.at) })
    ).json();
    expect(studio[0]).toMatchObject({
      id: reqId,
      status: 'rejected',
      rejectionReason: 'Shartnoma muddati tugagan',
    });
    const n = await prisma.notification.findFirstOrThrow({
      where: { userId: u.ownerB.userId, titleKey: 'notifications.payout_request_rejected' },
    });
    expect(n.params).toMatchObject({ amount: 1_500_000, reason: 'Shartnoma muddati tugagan' });
    expect(
      await prisma.auditLog.count({ where: { action: 'payout_request.reject', entityId: reqId } }),
    ).toBe(1);
    const filtered = (
      await http({
        method: 'GET',
        url: '/admin/payout-requests?status=rejected',
        headers: bearer(fin1.at),
      })
    ).json();
    expect(filtered.map((r: { id: string }) => r.id)).toEqual([reqId]);
  });

  it("poyga: bir tasdiqni ikki admin parallel tasdiqlaydi → bitta to'lov; parallel 'to'landi' → bitta ledger yozuvi", async () => {
    const reqId = await studioRequest('ownerB', P.ownerB, 1_000_000);
    const ap = await post(fin1, `/admin/payout-requests/${reqId}/approve`, {});
    const approvalId = ap.json().approvalRequest.id as string;
    await Promise.all([h.stepUp(fin2), h.stepUp(fin3)]);
    const both = await Promise.all(
      [fin2, fin3].map((a) =>
        http({
          method: 'POST',
          url: `/admin/approval-requests/${approvalId}/approve`,
          headers: bearer(a.at),
          payload: {},
        }),
      ),
    );
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await prisma.payout.count({ where: { payoutRequestId: reqId } })).toBe(1);
    // DB kafolati: so'rovga ikkinchi faol to'lov qo'shib bo'lmaydi.
    const pr = await prisma.payoutRequest.findUniqueOrThrow({ where: { id: reqId } });
    await expect(
      prisma.payout.create({
        data: {
          payoutRequestId: reqId,
          holderType: 'artist',
          artistId: ids.b,
          payoutAccountId: pr.payoutAccountId,
          amountMinor: 1n,
          netAmountMinor: 1n,
          status: 'processing',
        },
      }),
    ).rejects.toThrow();
    await Promise.all([h.stepUp(fin2), h.stepUp(fin3)]);
    const paid = await Promise.all(
      [fin2, fin3].map((a, i) =>
        http({
          method: 'POST',
          url: `/admin/payout-requests/${reqId}/mark-paid`,
          headers: bearer(a.at),
          payload: { externalRef: `RACE-${i}` },
        }),
      ),
    );
    expect(paid.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(
      await prisma.ledgerEntry.count({
        where: { payoutRequestId: reqId, type: 'payout_hold_reversal' },
      }),
    ).toBe(1);
    expect(
      await prisma.ledgerEntry.count({
        where: { artistId: ids.b, type: 'payout', note: { startsWith: 'RACE-' } },
      }),
    ).toBe(1);
    expect(await available(ids.b)).toBe(400_000_000n);
    expect(await openHolds(ids.b)).toEqual([]);
  });

  it("bank xatosi: mark-failed hold'ni qaytaradi; rekvizit almashtirilgan so'rovni tasdiqlab bo'lmaydi", async () => {
    const reqId = await studioRequest('ownerB', P.ownerB, 300_000);
    const ap = await post(fin1, `/admin/payout-requests/${reqId}/approve`, {});
    expect((await approveApproval(fin2, ap.json().approvalRequest.id)).json().status).toBe(
      'executed',
    );
    expect(
      (await post(fin2, `/admin/payout-requests/${reqId}/reject`, { reason: 'Kech qoldi' })).json()
        .code,
    ).toBe('PAYOUT_REQUEST_NOT_PENDING');
    const failed = await post(fin3, `/admin/payout-requests/${reqId}/mark-failed`, {
      reason: 'Hisob yopilgan',
    });
    expect(failed.json()).toMatchObject({
      status: 'failed',
      payout: { status: 'failed', failureReason: 'Hisob yopilgan' },
    });
    expect(await available(ids.b)).toBe(400_000_000n);
    expect(await openHolds(ids.b)).toEqual([]);
    expect(
      await prisma.notification.count({
        where: { userId: u.ownerB.userId, titleKey: 'notifications.payout_request_failed' },
      }),
    ).toBe(1);

    const req2 = await studioRequest('ownerB', P.ownerB, 200_000);
    // Rekvizit almashtirildi (eski hisob o'chirildi): eski hisobga pul yuborilmaydi — tasdiq 409, rad etish mumkin.
    await prisma.payoutAccount.update({
      where: { id: ids.accB },
      data: { isDefault: false, deletedAt: new Date() },
    });
    expect((await post(fin1, `/admin/payout-requests/${req2}/approve`, {})).json().code).toBe(
      'PAYOUT_ACCOUNT_NOT_VERIFIED',
    );
    const d = (
      await http({ method: 'GET', url: `/admin/payout-requests/${req2}`, headers: bearer(fin1.at) })
    ).json();
    expect(d.account.current).toBe(false);
    expect(d.history.length).toBeGreaterThanOrEqual(3);
    expect(
      (
        await post(fin1, `/admin/payout-requests/${req2}/reject`, {
          reason: 'Rekvizit almashtirilgan',
        })
      ).statusCode,
    ).toBe(200);
    expect(await openHolds(ids.b)).toEqual([]);
  });
});
