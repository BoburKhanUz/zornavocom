/**
 * Yuk tashlash (common/http/load-shed.ts) — butun ilova orqali (alohida jarayon: env app yuklanishidan OLDIN).
 * LOAD_SHED_MAX_IN_FLIGHT=1: bitta so'rov bajarilayotganda qolganlari darhol 503 OVERLOADED + Retry-After oladi;
 * healthcheck va to'lov webhook'lari rad etilmaydi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Inject } from './utils';

process.env.LOAD_SHED_ENABLED = 'true';
process.env.LOAD_SHED_MAX_IN_FLIGHT = '1';
process.env.LOAD_SHED_MAX_EVENT_LOOP_DELAY_MS = '0';
process.env.LOAD_SHED_RETRY_AFTER_SEC = '7';

describe('Yuk tashlash (503 OVERLOADED)', () => {
  let app: NestFastifyApplication;
  let http: Inject;

  before(async () => {
    const utils = await import('./utils');
    await utils.flushRedis();
    app = await utils.bootApp();
    http = utils.injector(app);
  });

  after(async () => {
    await app?.close();
  });

  it("chegaradan ortiq parallel so'rovlar 503 + Retry-After, apiErrorSchema ko'rinishida", async () => {
    const res = await Promise.all(
      Array.from({ length: 4 }, () => http({ method: 'GET', url: '/genres' })),
    );
    const codes = res.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 503, 503, 503]);
    const shed = res.find((r) => r.statusCode === 503)!;
    expect(shed.headers['retry-after']).toBe('7');
    expect(shed.json()).toEqual({
      statusCode: 503,
      code: 'OVERLOADED',
      message: expect.any(String),
    });
    // Hisoblagich qaytadi: keyingi yakka so'rov qabul qilinadi.
    expect((await http({ method: 'GET', url: '/genres' })).statusCode).toBe(200);
  });

  it("healthcheck va webhook'lar band paytda ham qabul qilinadi; metrika yoziladi", async () => {
    const [busy, live, ready, hook] = await Promise.all([
      http({ method: 'GET', url: '/genres' }),
      http({ method: 'GET', url: '/health/live' }),
      http({ method: 'GET', url: '/health' }),
      http({
        method: 'POST',
        url: '/billing/webhooks/payme',
        payload: { id: 1, method: 'CheckPerformTransaction', params: {} },
      }),
    ]);
    expect(busy.statusCode).toBe(200);
    expect(live.statusCode).toBe(200);
    expect(ready.statusCode).toBe(200);
    expect(hook.statusCode).not.toBe(503);
    const { MetricsService } = await import('../src/metrics/metrics.service');
    const text = await app.get(MetricsService).registry.metrics();
    expect(text).toMatch(/zornavo_load_shed_total\{reason="in_flight",app="zornavo-api"\} 3/);
  });
});
