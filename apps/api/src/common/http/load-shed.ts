import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { monitorEventLoopDelay, performance, type IntervalHistogram } from 'node:perf_hooks';

/**
 * Yuk tashlash (load shedding): jarayon to'yinganda yangi so'rovlarni darhol `503 OVERLOADED` + `Retry-After`
 * bilan rad etadi, qabul qilinganlar esa tez xizmat qilinadi (navbat cheksiz o'smaydi, p99 o'nlab soniyaga
 * chiqmaydi — docs/LOAD-TESTING.md). Ikki signal (birortasi yetarli):
 *  - event-loop kechikishi: oxirgi `sampleMs` oynasidagi o'rtacha kechikish yoki o'lchov taymerining
 *    kechikishi (kattasi) > `maxEventLoopDelayMs`;
 * *  - bir vaqtda bajarilayotgan so'rovlar soni `maxInFlight` ga yetgan (0 — o'chiq).
 * Istisnolar (hech qachon rad etilmaydi): healthcheck'lar (`/health*` — aks holda Docker/Traefik konteynerni
 * "nosog'lom" deb qayta ishga tushirib, yukni boshqa replikaga ag'daradi), `/metrics`, to'lov va SMS
 * webhook'lari (`/billing/webhooks/*`, `/webhooks/*`: Payme/Click sinxron chaqiradi — 503 to'lovni bekor qiladi;
 * hajmi kichik, pul bilan bog'liq). docs/runbooks/scaling.md.
 */
export interface LoadShedOptions {
  enabled: boolean;
  maxEventLoopDelayMs: number;
  maxInFlight: number;
  retryAfterSec: number;
  sampleMs: number;
  /** Rad etilgan so'rovlar hisoblagichi (Prometheus). */
  onShed?: (reason: 'event_loop' | 'in_flight') => void;
}

const EXEMPT = [
  /^\/health(\/|$|\?)/,
  /^\/metrics(\/|$|\?)/,
  /^\/billing\/webhooks\//,
  /^\/webhooks\//,
];

export const isShedExempt = (url: string): boolean => EXEMPT.some((re) => re.test(url));

export class LoadShedder {
  private histogram: IntervalHistogram | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** Oxirgi oynadagi o'rtacha event-loop kechikishi, ms. */
  eventLoopDelayMs = 0;
  inFlight = 0;

  constructor(private readonly opts: LoadShedOptions) {}

  start(): void {
    if (!this.opts.enabled || this.opts.maxEventLoopDelayMs <= 0 || this.timer) return;
    const resolution = 10;
    const sampleMs = this.opts.sampleMs;
    this.histogram = monitorEventLoopDelay({ resolution });
    this.histogram.enable();
    let last = performance.now();
    this.timer = setInterval(() => {
      const h = this.histogram!;
      const now = performance.now();
      // Ikki o'lchov, kattasi olinadi: (1) histogramma o'rtachasi (doimiy to'yinish; monitor o'z `resolution`
      // qadamini qo'shadi), (2) shu taymerning kechikishi (oynadagi eng uzun bloklanish — histogramma uni
      // taymerlar tartibi tufayli keyingi oynaga yozishi mumkin).
      const mean = h.count > 0 ? Math.max(0, h.mean / 1e6 - resolution) : 0;
      const drift = Math.max(0, now - last - sampleMs);
      last = now;
      this.eventLoopDelayMs = Math.max(mean, drift);
      h.reset();
    }, sampleMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.histogram?.disable();
    this.timer = null;
    this.histogram = null;
  }

  /** Rad etish sababi yoki null (qabul). */
  check(): 'event_loop' | 'in_flight' | null {
    if (!this.opts.enabled) return null;
    if (this.opts.maxInFlight > 0 && this.inFlight >= this.opts.maxInFlight) return 'in_flight';
    if (this.opts.maxEventLoopDelayMs > 0 && this.eventLoopDelayMs > this.opts.maxEventLoopDelayMs)
      return 'event_loop';
    return null;
  }

  register(fastify: FastifyInstance): void {
    if (!this.opts.enabled) return;
    this.start();
    fastify.addHook('onClose', async () => this.stop());
    const counted = Symbol('loadShedCounted');
    type Req = FastifyRequest & { [counted]?: boolean };
    fastify.addHook('onRequest', (req: Req, reply: FastifyReply, done: (err?: Error) => void) => {
      if (isShedExempt(req.url)) return done();
      const reason = this.check();
      if (reason) {
        this.opts.onShed?.(reason);
        void reply
          .code(503)
          .header('retry-after', String(this.opts.retryAfterSec))
          .header('cache-control', 'no-store')
          .header('connection', 'close')
          .send({
            statusCode: 503,
            code: 'OVERLOADED',
            message: "Server band. Birozdan keyin qayta urinib ko'ring",
          });
        return;
      }
      req[counted] = true;
      this.inFlight++;
      done();
    });
    const release = (req: Req) => {
      if (req[counted]) {
        req[counted] = false;
        this.inFlight--;
      }
    };
    fastify.addHook('onResponse', (req: Req, _reply, done) => {
      release(req);
      done();
    });
    // Klient ulanishni uzsa onResponse chaqirilmasligi mumkin.
    fastify.addHook('onRequestAbort', (req: Req, done) => {
      release(req);
      done();
    });
  }
}
