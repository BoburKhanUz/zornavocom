/**
 * SEC2-N11: hold hal qilish (`resolveHold`) va run tasdig'i (`postRun`) parallel bo'lganda escrow qolib ketmasligi.
 * Deterministik interleaving: blokirovkachi tranzaksiya ledger'ga ziddiyatli (unikal) escrow yozuvini commit
 * qilmasdan ushlab turadi → postRun hold'larni o'qib bo'lgach INSERT'da kutadi → shu paytda resolveHold
 * chaqiriladi → blokirovkachi rollback. Tuzatishsiz: resolveHold escrow yozuvlarini ko'rmaydi (0 yozuv), postRun esa
 * hold'ni ochiq deb ko'rgan — escrow qoladi. Tuzatish bilan: resolveHold hold qulfini kutadi va qoldiqni hal qiladi.
 */
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { addMonths } from '../src/royalty/royalty-calc';
import { tashkentMonth, tashkentMonthRange } from '../src/royalty/royalty-rules';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Royalti escrow: resolveHold ‖ postRun poygasi (SEC2-N11)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let blocker: PrismaClient;
  const h = adminHelpers(() => ({ app, http, prisma }));
  const month = addMonths(tashkentMonth(new Date()), -1);
  const range = tashkentMonthRange(month);
  let calcAdmin: TestAdmin;
  let approver: TestAdmin;
  let artistId = '';
  let trackId = '';

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await prisma.$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('play_events', 3, 1)`);
    blocker = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    calcAdmin = await h.makeAdmin('+998903110001', 'royalty.read', 'royalty.calculate');
    approver = await h.makeAdmin('+998903110002', 'royalty.read', 'royalty.approve');
    const a = await prisma.artist.create({
      data: { slug: `race-${Date.now()}`, name: 'Race Artist' },
    });
    const t = await prisma.track.create({
      data: {
        slug: `race-t-${Date.now()}`,
        title: 'race',
        durationMs: 180_000,
        status: 'published',
        rightsHolderType: 'artist',
        ownerArtistId: a.id,
      },
    });
    artistId = a.id;
    trackId = t.id;
    for (let d = 1; d <= 3; d++) {
      const at = new Date(range.start.getTime() + (d * 24 + 12) * 3600_000);
      await prisma.$executeRaw`INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, rights_holder_type, rights_holder_id, duration_listened_ms, track_duration_ms, counted, received_at)
        VALUES (${at}, ${randomUUID()}::uuid, ${randomUUID()}::uuid, ${t.id}::uuid, 'artist'::"RightsHolderType", ${a.id}::uuid, 60000, 180000, true, ${at})`;
    }
  });

  after(async () => {
    await blocker?.$disconnect();
    await app?.close();
  });

  it("parallel tasdiq va hold release — escrow to'liq hal qilinadi", async () => {
    const period = await http({
      method: 'POST',
      url: '/admin/royalties/periods',
      headers: bearer(calcAdmin.at),
      payload: { month: month.slice(0, 7) },
    });
    const periodId = period.json().id;
    await h.stepUp(calcAdmin);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/royalties/periods/${periodId}/revenue-inputs`,
          headers: bearer(calcAdmin.at),
          payload: { source: 'ads', description: 'Reklama', grossMinor: '10000000' },
        })
      ).statusCode,
    ).toBe(201);
    const hold = await http({
      method: 'POST',
      url: '/admin/royalties/holds',
      headers: bearer(approver.at),
      payload: { trackId, validFrom: range.start.toISOString(), reason: 'Nizo' },
    });
    expect(hold.statusCode).toBe(201);
    const holdId: string = hold.json().id;
    const run = await http({
      method: 'POST',
      url: `/admin/royalties/periods/${periodId}/runs`,
      headers: bearer(calcAdmin.at),
      payload: { inline: true },
    });
    expect(run.json().status).toBe('completed');
    const runId: string = run.json().id;
    const req = await http({
      method: 'POST',
      url: `/admin/royalties/runs/${runId}/request-approval`,
      headers: bearer(calcAdmin.at),
      payload: { reason: 'Oylik' },
    });
    expect(req.statusCode).toBe(201);
    const st = await prisma.royaltyStatement.findFirstOrThrow({ where: { runId, artistId } });

    // Blokirovkachi: postRun yozadigan escrow qatori bilan bir xil unikal kalit (commit qilinmaydi).
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let inserted!: () => void;
    const ready = new Promise<void>((r) => (inserted = r));
    const blockerTx = blocker
      .$transaction(
        async (tx) => {
          await tx.ledgerEntry.create({
            data: {
              holderType: 'artist',
              artistId,
              type: 'royalty_hold',
              amountMinor: 1n,
              statementId: st.id,
              royaltyHoldId: holdId,
              note: 'blocker',
            },
          });
          inserted();
          await held;
          throw new Error('rollback');
        },
        { timeout: 60_000 },
      )
      .catch((e: Error) => e);
    await ready;

    const lockWaiters = async () =>
      Number(
        (
          await prisma.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`
        )[0].n,
      );
    const waitFor = async (cond: () => Promise<boolean>, ms = 15_000) => {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        if (await cond()) return true;
        await sleep(50);
      }
      return false;
    };

    const approveP = http({
      method: 'POST',
      url: `/admin/approval-requests/${req.json().id}/approve`,
      headers: bearer(approver.at),
      payload: { note: 'ok' },
    });
    expect(await waitFor(async () => (await lockWaiters()) >= 1)).toBe(true); // postRun INSERT'da kutyapti
    let resolveDone = false;
    const resolveP = http({
      method: 'POST',
      url: `/admin/royalties/holds/${holdId}/resolve`,
      headers: bearer(approver.at),
      payload: { resolution: 'released' },
    }).then((r) => {
      resolveDone = true;
      return r;
    });
    // Tuzatish bilan resolveHold hold qulfini kutadi (2 ta kutuvchi); tuzatishsiz u darhol tugaydi.
    await waitFor(async () => resolveDone || (await lockWaiters()) >= 2, 5_000);
    release();
    expect(String(await blockerTx)).toMatch(/rollback/);
    const [approved, resolved] = await Promise.all([approveP, resolveP]);
    expect(approved.json().status).toBe('executed');
    expect(resolved.statusCode).toBe(200);

    const entries = await prisma.ledgerEntry.findMany({ where: { royaltyHoldId: holdId } });
    const sum = (type: string) =>
      entries.filter((e) => e.type === type).reduce((a, e) => a + e.amountMinor, 0n);
    expect(sum('royalty_hold')).toBeGreaterThan(0n);
    expect(sum('royalty_release')).toBe(sum('royalty_hold'));
    const bal = (
      await http({ method: 'GET', url: '/admin/royalties/balances', headers: bearer(calcAdmin.at) })
    ).json();
    expect(bal.find((b: { holderId: string }) => b.holderId === artistId)).toMatchObject({
      heldMinor: '0',
      availableMinor: sum('royalty_hold').toString(),
    });
  });
});
