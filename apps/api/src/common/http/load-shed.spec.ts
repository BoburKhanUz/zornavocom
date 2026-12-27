import Fastify, { type FastifyInstance } from 'fastify';
import { isShedExempt, LoadShedder } from './load-shed';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('LoadShedder', () => {
  let app: FastifyInstance;
  const shed: string[] = [];
  // /slow handler'lari shu "darvoza" ochilguncha kutadi: yuklangan mashinada ham natija vaqtga bog'liq emas.
  let gate: { open: () => void; promise: Promise<void> } | null = null;
  let entered = 0;
  const makeGate = () => {
    let open!: () => void;
    const promise = new Promise<void>((r) => (open = r));
    return { open, promise };
  };

  async function build(opts: {
    maxInFlight?: number;
    maxEventLoopDelayMs?: number;
    enabled?: boolean;
  }) {
    app = Fastify();
    const shedder = new LoadShedder({
      enabled: opts.enabled ?? true,
      maxInFlight: opts.maxInFlight ?? 0,
      maxEventLoopDelayMs: opts.maxEventLoopDelayMs ?? 0,
      retryAfterSec: 3,
      sampleMs: 50,
      onShed: (r) => shed.push(r),
    });
    shedder.register(app);
    app.get('/slow', async () => {
      entered++;
      if (gate) await gate.promise;
      else await sleep(150);
      return { ok: true };
    });
    app.get('/health/live', async () => ({ status: 'ok' }));
    app.post('/billing/webhooks/payme', async () => ({ result: 'ok' }));
    await app.listen({ port: 0, host: '127.0.0.1' });
    return { shedder, base: `http://127.0.0.1:${(app.server.address() as { port: number }).port}` };
  }

  afterEach(async () => {
    shed.length = 0;
    gate?.open();
    gate = null;
    entered = 0;
    await app?.close();
  });

  it('in-flight chegarasidan oshganini 503 OVERLOADED + Retry-After bilan darhol rad etadi', async () => {
    const { base, shedder } = await build({ maxInFlight: 2 });
    gate = makeGate();
    const call = () =>
      fetch(`${base}/slow`).then(async (r) => ({
        status: r.status,
        retry: r.headers.get('retry-after'),
        body: await r.json(),
      }));
    // Avval 2 ta so'rov handler ichida "osilib" turadi, keyin qolgan 3 tasi yuboriladi — ular darhol rad etilishi kerak.
    const held = [call(), call()];
    while (entered < 2) await sleep(5);
    const rejectedNow = await Promise.all([call(), call(), call()]);
    gate.open();
    const res = [...(await Promise.all(held)), ...rejectedNow];
    const ok = res.filter((r) => r.status === 200);
    const rejected = res.filter((r) => r.status === 503);
    expect(ok).toHaveLength(2);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) {
      expect(r.retry).toBe('3');
      expect(r.body).toEqual({ statusCode: 503, code: 'OVERLOADED', message: expect.any(String) });
      // darvoza ochilmasdan javob qaytgan — demak sekin handler'ni kutmagan
    }
    expect(shed).toEqual(['in_flight', 'in_flight', 'in_flight']);
    expect(shedder.inFlight).toBe(0); // hisoblagich qaytadi
    gate = null;
    expect((await fetch(`${base}/slow`)).status).toBe(200);
  });

  it("event-loop kechikishi oshsa rad etadi; healthcheck va webhook'lar istisno", async () => {
    const { base, shedder } = await build({ maxEventLoopDelayMs: 30 });
    // Event loop'ni bir necha marta bloklaymiz (CPU to'yinishi).
    for (let i = 0; i < 4; i++) {
      const until = Date.now() + 120;
      while (Date.now() < until) {
        /* band */
      }
      await sleep(5);
    }
    expect(shedder.eventLoopDelayMs).toBeGreaterThan(30);
    const r = await fetch(`${base}/slow`);
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('3');
    expect((await fetch(`${base}/health/live`)).status).toBe(200);
    expect((await fetch(`${base}/billing/webhooks/payme`, { method: 'POST' })).status).toBe(200);
    expect(shed).toContain('event_loop');
    // Yuk tushgach (keyingi oyna) yana qabul qiladi.
    await sleep(160);
    expect(shedder.eventLoopDelayMs).toBeLessThan(30);
    expect((await fetch(`${base}/slow`)).status).toBe(200);
  });

  it("o'chirilgan bo'lsa hech narsani rad etmaydi", async () => {
    const { base } = await build({ enabled: false, maxInFlight: 1 });
    const res = await Promise.all(
      Array.from({ length: 3 }, () => fetch(`${base}/slow`).then((r) => r.status)),
    );
    expect(res).toEqual([200, 200, 200]);
  });

  it("istisno yo'llar", () => {
    expect(isShedExempt('/health')).toBe(true);
    expect(isShedExempt('/health/live')).toBe(true);
    expect(isShedExempt('/health?x=1')).toBe(true);
    expect(isShedExempt('/metrics')).toBe(true);
    expect(isShedExempt('/billing/webhooks/click/prepare')).toBe(true);
    expect(isShedExempt('/webhooks/sms/onlinegroup')).toBe(true);
    expect(isShedExempt('/healthz-not')).toBe(false);
    expect(isShedExempt('/tracks/1')).toBe(false);
    expect(isShedExempt('/billing/checkout')).toBe(false);
  });
});
