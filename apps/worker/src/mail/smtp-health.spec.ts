import { MetricsService } from '../../../api/src/metrics/metrics.service';
import { WorkerMetrics } from '../common/metrics';
import { MetricsServer } from '../common/metrics-server';
import { SmtpHealthService } from './smtp-health';

type Cfg = Record<string, string | undefined>;

function setup(opts: {
  production?: boolean;
  transport?: string;
  smtp?: Cfg;
  reachable?: boolean;
  throws?: boolean;
}) {
  const config = {
    isProduction: opts.production ?? true,
    get: (k: string) =>
      ({ MAIL_TRANSPORT: opts.transport ?? 'queue', MAIL_FROM: 'Zornavo <no-reply@zornavo.com>' })[
        k
      ],
  };
  const integrations = {
    get: jest.fn(async () => {
      if (opts.throws) throw new Error('db down');
      return opts.smtp ?? {};
    }),
  };
  const mailer = { verify: jest.fn(async () => opts.reachable ?? true) };
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const metrics = new WorkerMetrics(new MetricsService());
  const svc = new SmtpHealthService(
    config as never,
    integrations as never,
    mailer as never,
    metrics,
    logger as never,
  );
  const gauge = async () =>
    (await metrics.registry.getSingleMetric('zornavo_worker_smtp_ready')!.get()).values;
  return { svc, mailer, logger, gauge, integrations };
}

const full = {
  host: 'smtp.example.com',
  port: '587',
  user: 'mailer',
  password: 's3cret-value',
  from: 'no-reply@zornavo.com',
};

describe('SMTP ishga tushish tekshiruvi', () => {
  it('production + MAIL_TRANSPORT=queue, sozlanmagan: unconfigured, gauge 0, yiqilmaydi, qiymatlar logga tushmaydi', async () => {
    const { svc, gauge, logger, mailer } = setup({
      smtp: { host: 'smtp.example.com', password: 's3cret-value' },
    });
    await expect(svc.onApplicationBootstrap()).resolves.toBeUndefined();
    svc.onApplicationShutdown();
    expect(svc.current()).toMatchObject({ state: 'unconfigured', missing: ['port', 'user'] });
    expect(mailer.verify).not.toHaveBeenCalled();
    expect(await gauge()).toEqual([
      expect.objectContaining({ value: 0, labels: { state: 'unconfigured' } }),
    ]);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('s3cret-value');
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('smtp.example.com');
  });

  it("to'liq sozlangan va server javob beradi: ok, gauge 1; javob bermasa — unreachable", async () => {
    const a = setup({ smtp: full, reachable: true });
    expect((await a.svc.check()).state).toBe('ok');
    expect(await a.gauge()).toEqual([
      expect.objectContaining({ value: 1, labels: { state: 'ok' } }),
    ]);
    const b = setup({ smtp: full, reachable: false });
    expect((await b.svc.check()).state).toBe('unreachable');
    expect(await b.gauge()).toEqual([
      expect.objectContaining({ value: 0, labels: { state: 'unreachable' } }),
    ]);
  });

  it('keyingi tekshiruvda tiklanadi (admin seyfga kalit kiritdi)', async () => {
    const s = setup({ smtp: {} });
    expect((await s.svc.check()).state).toBe('unconfigured');
    s.integrations.get.mockResolvedValueOnce(full as never);
    expect((await s.svc.check()).state).toBe('ok');
    expect(await s.gauge()).toEqual([
      expect.objectContaining({ value: 1, labels: { state: 'ok' } }),
    ]);
  });

  it('production emas yoki MAIL_TRANSPORT=console — tekshirilmaydi (not_required, gauge 1)', async () => {
    const a = setup({ production: false, smtp: {} });
    expect((await a.svc.check()).state).toBe('not_required');
    const b = setup({ transport: 'console', smtp: {} });
    expect((await b.svc.check()).state).toBe('not_required');
    expect(await b.gauge()).toEqual([expect.objectContaining({ value: 1 })]);
  });

  it("tekshiruvning o'zi xato bersa (seyf o'qilmadi) — unreachable, istisno chiqmaydi", async () => {
    const s = setup({ throws: true });
    await expect(s.svc.check()).resolves.toMatchObject({ state: 'unreachable' });
  });
});

describe('/health: SMTP holati (degraded, 503 emas)', () => {
  const server = (state: string, missing: string[] = [], dbOk = true) =>
    new MetricsServer(
      {} as never,
      {} as never,
      {
        $queryRaw: () => (dbOk ? Promise.resolve([1]) : Promise.reject(new Error('down'))),
      } as never,
      {} as never,
      { ping: async () => 'PONG' } as never,
      {} as never,
      { current: () => ({ state, missing, checkedAt: null }) } as never,
      { health: () => ({ mode: 'daemon', stale: false }) } as never,
    );

  it('SMTP sozlanmagan — ok: true (konteyner qayta ishga tushmaydi), status: degraded, faqat maydon nomlari', async () => {
    expect(await server('unconfigured', ['password']).health()).toEqual({
      ok: true,
      status: 'degraded',
      redis: true,
      db: true,
      smtp: { state: 'unconfigured', missing: ['password'] },
      clamav: { mode: 'daemon', stale: false },
    });
  });
  it("SMTP ok yoki talab qilinmaydi — status: ok; DB yo'q — down", async () => {
    expect((await server('ok').health()).status).toBe('ok');
    expect((await server('not_required').health()).status).toBe('ok');
    expect(await server('ok', [], false).health()).toMatchObject({ ok: false, status: 'down' });
  });
});
