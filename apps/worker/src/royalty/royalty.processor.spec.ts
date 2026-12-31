import pino from 'pino';
import { PermanentJobError } from '../common/errors';
import { BillingProcessor } from '../billing/billing.processor';
import { monthPeriod, RoyaltyProcessor } from './royalty.processor';
import { RoyaltyEngineNotIntegrated } from './royalty-engine';

const ctx = { job: {} as never, log: pino({ level: 'silent' }), workDir: async () => '/tmp' };

const sendPending = jest.fn().mockResolvedValue({ changes: 1, notified: 2 });
const notices = { sendPending } as never;

describe('royalty job shell', () => {
  const period = {
    id: 'p1',
    periodStart: new Date('2026-04-01T00:00:00Z'),
    periodEnd: new Date('2026-04-30T00:00:00Z'),
    status: 'open',
  };
  const prisma = (over: Partial<typeof period> = {}, running: unknown = null) => ({
    royaltyPeriod: {
      findUnique: jest.fn().mockResolvedValue({ ...period, ...over }),
      upsert: jest.fn().mockResolvedValue({ ...period, ...over }),
    },
    royaltyCalculationRun: { findFirst: jest.fn().mockResolvedValue(running) },
  });

  it("monthPeriod: o'tgan oy yoki berilgan oy", () => {
    expect(monthPeriod('2026-02-01')).toEqual({
      start: new Date('2026-02-01T00:00:00Z'),
      end: new Date('2026-02-28T00:00:00Z'),
    });
    const p = monthPeriod();
    expect(p.start.getUTCDate()).toBe(1);
    expect(p.end < new Date()).toBe(true);
  });

  it('hisobni ROYALTY_ENGINE ga topshiradi (kontrakt)', async () => {
    const engine = {
      calculate: jest.fn().mockResolvedValue({ runId: 'r1', status: 'completed' }),
      executeRun: jest.fn(),
    };
    const db = prisma();
    const p = new RoyaltyProcessor(db as never, engine, notices);
    await expect(p.calculate({ month: '2026-04-01' }, ctx)).resolves.toEqual({
      runId: 'r1',
      status: 'completed',
    });
    expect(db.royaltyPeriod.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { periodStart: new Date('2026-04-01T00:00:00Z') } }),
    );
    expect(engine.calculate).toHaveBeenCalledWith({
      periodId: 'p1',
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      rerun: false,
      requestedById: undefined,
    });
  });

  it('tasdiqlangan davr qayta hisoblanmaydi, hisoblangan — faqat rerun bilan', async () => {
    const engine = { calculate: jest.fn(), executeRun: jest.fn() };
    await expect(
      new RoyaltyProcessor(prisma({ status: 'approved' }) as never, engine, notices).calculate(
        { periodId: '0190f0f0-0000-7000-8000-000000000001' },
        ctx,
      ),
    ).resolves.toEqual({ skipped: 'period_approved' });
    await expect(
      new RoyaltyProcessor(prisma({ status: 'calculated' }) as never, engine, notices).calculate(
        {},
        ctx,
      ),
    ).resolves.toEqual({ skipped: 'already_calculated' });
    expect(engine.calculate).not.toHaveBeenCalled();
  });

  it('parallel hisob — vaqtinchalik xato (qayta urinish)', async () => {
    const engine = { calculate: jest.fn(), executeRun: jest.fn() };
    const p = new RoyaltyProcessor(
      prisma({}, { id: 'r0', createdAt: new Date() }) as never,
      engine,
      notices,
    );
    await expect(p.calculate({}, ctx)).rejects.not.toBeInstanceOf(PermanentJobError);
  });

  it("dvigatel ulanmagan — qaytarib bo'lmaydigan xato (DLQ + alert)", async () => {
    const p = new RoyaltyProcessor(prisma() as never, new RoyaltyEngineNotIntegrated(), notices);
    await expect(p.calculate({}, ctx)).rejects.toThrow(/ROYALTY_ENGINE_NOT_INTEGRATED/);
  });
});

describe('billing processor', () => {
  it('har bir billing job nomi API BillingJobsService.run(name, data) ga uzatiladi', async () => {
    const billing = { run: jest.fn().mockResolvedValue({ processed: 2 }) };
    const p = new BillingProcessor(billing as never);
    const h = p.handlers();
    expect(Object.keys(h).sort()).toEqual([
      'billing.charge',
      'billing.expire_pending',
      'billing.fiscal_retry',
      'billing.retention',
      'billing.sweep',
    ]);
    await expect(h['billing.sweep']!({ limit: 500 } as never, ctx)).resolves.toEqual({
      processed: 2,
    });
    expect(billing.run).toHaveBeenCalledWith('billing.sweep', { limit: 500 });
  });
});

it('royalty-share-notices: API servisiga topshiradi', async () => {
  const p = new RoyaltyProcessor({} as never, new RoyaltyEngineNotIntegrated(), notices);
  await expect(p.handlers()['royalty-share-notices']!({}, ctx)).resolves.toEqual({
    changes: 1,
    notified: 2,
  });
});

describe('royalty-execute-run', () => {
  const ctx2 = { job: {} as never, log: pino({ level: 'silent' }), workDir: async () => '/tmp' };
  it("run'ni ROYALTY_ENGINE.executeRun ga topshiradi", async () => {
    const engine = {
      calculate: jest.fn(),
      executeRun: jest.fn().mockResolvedValue({ runId: 'r9', status: 'completed' }),
    };
    const p = new RoyaltyProcessor({} as never, engine, notices);
    await expect(p.executeRun({ runId: 'r9' }, ctx2)).resolves.toEqual({
      runId: 'r9',
      status: 'completed',
    });
    expect(engine.executeRun).toHaveBeenCalledWith('r9');
  });
  it("dvigatel ulanmagan — qaytarib bo'lmaydigan xato", async () => {
    const p = new RoyaltyProcessor({} as never, new RoyaltyEngineNotIntegrated(), notices);
    await expect(p.executeRun({ runId: 'r9' }, ctx2)).rejects.toThrow(
      /ROYALTY_ENGINE_NOT_INTEGRATED/,
    );
  });
});
