import { ApiRoyaltyEngine } from './api-royalty-engine';

describe('ApiRoyaltyEngine (ROYALTY_ENGINE → API RoyaltyCalculationService)', () => {
  const input = {
    periodId: 'p1',
    periodStart: '2026-04-01',
    periodEnd: '2026-04-30',
    rerun: false,
    requestedById: 'u1',
  };

  it("yakunlangan run bo'lsa va rerun=false — yangisi yaratilmaydi", async () => {
    const prisma = {
      royaltyCalculationRun: {
        findFirst: jest.fn().mockResolvedValue({ id: 'r0', status: 'completed' }),
      },
    };
    const calc = { createRun: jest.fn(), execute: jest.fn() };
    const e = new ApiRoyaltyEngine(prisma as never, calc as never);
    await expect(e.calculate(input)).resolves.toEqual({ runId: 'r0', status: 'completed' });
    expect(calc.createRun).not.toHaveBeenCalled();
  });

  it('aks holda run yaratadi va bajaradi', async () => {
    const prisma = { royaltyCalculationRun: { findFirst: jest.fn().mockResolvedValue(null) } };
    const calc = {
      createRun: jest.fn().mockResolvedValue({ id: 'r1' }),
      execute: jest.fn().mockResolvedValue({ id: 'r1', status: 'completed' }),
    };
    const e = new ApiRoyaltyEngine(prisma as never, calc as never);
    await expect(e.calculate(input)).resolves.toEqual({ runId: 'r1', status: 'completed' });
    expect(calc.createRun).toHaveBeenCalledWith('p1', 'u1');
    expect(calc.execute).toHaveBeenCalledWith('r1');
  });

  it('rerun=true — har doim yangi run', async () => {
    const prisma = { royaltyCalculationRun: { findFirst: jest.fn() } };
    const calc = {
      createRun: jest.fn().mockResolvedValue({ id: 'r2' }),
      execute: jest.fn().mockResolvedValue({ id: 'r2', status: 'failed' }),
    };
    const e = new ApiRoyaltyEngine(prisma as never, calc as never);
    await expect(e.calculate({ ...input, rerun: true, requestedById: undefined })).resolves.toEqual(
      { runId: 'r2', status: 'failed' },
    );
    expect(prisma.royaltyCalculationRun.findFirst).not.toHaveBeenCalled();
    expect(calc.createRun).toHaveBeenCalledWith('p1', null);
  });
});

describe('ApiRoyaltyEngine.executeRun', () => {
  it('RoyaltyCalculationService.execute(runId) ga topshiradi', async () => {
    const calc = { execute: jest.fn().mockResolvedValue({ id: 'r5', status: 'completed' }) };
    const e = new ApiRoyaltyEngine({} as never, calc as never);
    await expect(e.executeRun('r5')).resolves.toEqual({ runId: 'r5', status: 'completed' });
    expect(calc.execute).toHaveBeenCalledWith('r5');
  });
});
