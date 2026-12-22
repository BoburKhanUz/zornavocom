import pino from 'pino';
import { PermanentJobError } from '../common/errors';
import { BillingProcessor } from '../billing/billing.processor';
import { BillingEngineNotIntegrated } from '../billing/billing-engine';
import { monthPeriod, RoyaltyProcessor } from './royalty.processor';
import { RoyaltyEngineNotIntegrated } from './royalty-engine';

const ctx = { job: {} as never, log: pino({ level: 'silent' }), workDir: async () => '/tmp' };

describe('royalty job shell', () => {
  const period = { id: 'p1', periodStart: new Date('2026-04-01T00:00:00Z'), periodEnd: new Date('2026-04-30T00:00:00Z'), status: 'open' };
  const prisma = (over: Partial<typeof period> = {}, running: unknown = null) => ({
    royaltyPeriod: { findUnique: jest.fn().mockResolvedValue({ ...period, ...over }), upsert: jest.fn().mockResolvedValue({ ...period, ...over }) },
    royaltyCalculationRun: { findFirst: jest.fn().mockResolvedValue(running) },
  });

  it('monthPeriod: o\'tgan oy yoki berilgan oy', () => {
    expect(monthPeriod('2026-02-01')).toEqual({ start: new Date('2026-02-01T00:00:00Z'), end: new Date('2026-02-28T00:00:00Z') });
    const p = monthPeriod();
    expect(p.start.getUTCDate()).toBe(1);
    expect(p.end < new Date()).toBe(true);
  });

  it('hisobni ROYALTY_ENGINE ga topshiradi (kontrakt)', async () => {
    const engine = { calculate: jest.fn().mockResolvedValue({ runId: 'r1', status: 'completed' }) };
    const db = prisma();
    const p = new RoyaltyProcessor(db as never, engine);
    await expect(p.calculate({ month: '2026-04-01' }, ctx)).resolves.toEqual({ runId: 'r1', status: 'completed' });
    expect(db.royaltyPeriod.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { periodStart: new Date('2026-04-01T00:00:00Z') } }));
    expect(engine.calculate).toHaveBeenCalledWith({ periodId: 'p1', periodStart: '2026-04-01', periodEnd: '2026-04-30', rerun: false, requestedById: undefined });
  });

  it('tasdiqlangan davr qayta hisoblanmaydi, hisoblangan — faqat rerun bilan', async () => {
    const engine = { calculate: jest.fn() };
    await expect(new RoyaltyProcessor(prisma({ status: 'approved' }) as never, engine).calculate({ periodId: '0190f0f0-0000-7000-8000-000000000001' }, ctx)).resolves.toEqual({ skipped: 'period_approved' });
    await expect(new RoyaltyProcessor(prisma({ status: 'calculated' }) as never, engine).calculate({}, ctx)).resolves.toEqual({ skipped: 'already_calculated' });
    expect(engine.calculate).not.toHaveBeenCalled();
  });

  it('parallel hisob — vaqtinchalik xato (qayta urinish)', async () => {
    const engine = { calculate: jest.fn() };
    const p = new RoyaltyProcessor(prisma({}, { id: 'r0', createdAt: new Date() }) as never, engine);
    await expect(p.calculate({}, ctx)).rejects.not.toBeInstanceOf(PermanentJobError);
  });

  it('dvigatel ulanmagan — qaytarib bo\'lmaydigan xato (DLQ + alert)', async () => {
    const p = new RoyaltyProcessor(prisma() as never, new RoyaltyEngineNotIntegrated());
    await expect(p.calculate({}, ctx)).rejects.toThrow(/ROYALTY_ENGINE_NOT_INTEGRATED/);
  });
});

describe('billing job shell', () => {
  const queues = { addBulk: jest.fn() };
  it('renewals: muddati kelgan obunalar engine.renew ga, bitta xato boshqalarini to\'xtatmaydi', async () => {
    const db = { subscription: { findMany: jest.fn().mockResolvedValue([{ id: 's1' }, { id: 's2' }, { id: 's3' }]) } };
    const engine = { renew: jest.fn().mockResolvedValueOnce({ status: 'renewed' }).mockRejectedValueOnce(new Error('card declined')).mockResolvedValueOnce({ status: 'failed' }), expire: jest.fn() };
    const p = new BillingProcessor(db as never, queues as never, engine);
    await expect(p.renewals({ now: '2026-05-01T00:00:00.000Z' }, ctx)).resolves.toEqual({ renewed: 1, error: 1, failed: 1 });
    expect(db.subscription.findMany.mock.calls[0][0].where).toMatchObject({ autoRenew: true, cancelAtPeriodEnd: false, currentPeriodEnd: { lte: new Date('2026-05-01T00:00:00.000Z') } });
  });
  it('ulanmagan dvigatel — DLQ', async () => {
    const db = { subscription: { findMany: jest.fn().mockResolvedValue([{ id: 's1' }]) } };
    await expect(new BillingProcessor(db as never, queues as never, new BillingEngineNotIntegrated()).expire({}, ctx)).rejects.toThrow(/BILLING_ENGINE_NOT_INTEGRATED/);
  });
  it('reminders: davr uchun bitta deterministik bildirishnoma', async () => {
    const db = { subscription: { findMany: jest.fn().mockResolvedValue([{ id: 's1', userId: 'u1', currentPeriodEnd: new Date('2026-05-03T10:00:00Z') }]) } };
    const p = new BillingProcessor(db as never, queues as never, new BillingEngineNotIntegrated());
    await expect(p.reminders({ now: '2026-05-01T00:00:00.000Z' })).resolves.toEqual({ queued: 1 });
    expect(queues.addBulk).toHaveBeenCalledWith('create-notification', [
      { data: expect.objectContaining({ userId: 'u1', type: 'subscription', titleKey: 'notifications.subscription_expiring', params: { date: '2026-05-03' }, dedupeKey: 'sub-expiring:s1:2026-05-03' }) },
    ]);
  });
});
