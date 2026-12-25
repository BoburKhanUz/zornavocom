import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { createServer, type Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import type { Logger } from 'pino';
import { WORKER_QUEUE_LIST } from '@zornavo/shared';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { WorkerConfig } from '../config/worker-config.service';
import { SmtpHealthService, type SmtpStatus } from '../mail/smtp-health';
import { ClamavService, type ClamavHealth } from '../media/clamav.service';
import { LOGGER } from './logger';
import { WorkerMetrics } from './metrics';
import { BULL_CONNECTION, QueueService } from './queues';

const STATES = [
  'waiting',
  'active',
  'delayed',
  'failed',
  'completed',
  'paused',
  'prioritized',
] as const;

/**
 * Ichki HTTP: `/metrics` (Prometheus, Bearer METRICS_TOKEN bilan — API bilan bir xil) va `/health`
 * (Redis + PostgreSQL). Port faqat ichki `monitoring` tarmog'ida (hostga ochilmaydi).
 */
@Injectable()
export class MetricsServer implements OnApplicationBootstrap, OnApplicationShutdown {
  private server?: Server;

  constructor(
    private readonly metrics: WorkerMetrics,
    private readonly queues: QueueService,
    private readonly prisma: PrismaService,
    private readonly config: WorkerConfig,
    @Inject(BULL_CONNECTION) private readonly redis: Redis,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly smtp: SmtpHealthService,
    private readonly clamav: ClamavService,
  ) {}

  private authorized(header: string | undefined): boolean {
    const token = this.config.get('METRICS_TOKEN');
    if (!token) return !this.config.isProduction;
    const given = Buffer.from((header ?? '').replace(/^Bearer\s+/i, ''));
    const want = Buffer.from(token);
    return given.length === want.length && timingSafeEqual(given, want);
  }

  async collectQueueDepth(): Promise<void> {
    for (const name of WORKER_QUEUE_LIST) {
      const counts = await this.queues.queue(name).getJobCounts(...STATES);
      for (const s of STATES) this.metrics.queueJobs.set({ queue: name, state: s }, counts[s] ?? 0);
    }
  }

  /**
   * `ok` (HTTP 200/503) faqat Redis va PostgreSQL'ga bog'liq — SMTP yo'qligi konteynerni qayta ishga tushirmasligi kerak.
   * SMTP tayyor bo'lmasa yoki ClamAV imzo bazasi (ondemand) yo'q/3 kundan eski bo'lsa `status: 'degraded'`
   * (xatlar navbatda kutadi; skan ishlayveradi, lekin yangi imzolarsiz — WorkerClamavDbStale ogohlantirishi).
   */
  async health(): Promise<{
    ok: boolean;
    status: 'ok' | 'degraded' | 'down';
    redis: boolean;
    db: boolean;
    smtp: Pick<SmtpStatus, 'state' | 'missing'>;
    clamav: ClamavHealth;
  }> {
    const [redis, db] = await Promise.all([
      this.redis
        .ping()
        .then((r) => r === 'PONG')
        .catch(() => false),
      this.prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    ]);
    const { state, missing } = this.smtp.current();
    const clamav = this.clamav.health();
    const ok = redis && db;
    const smtpOk = state === 'ok' || state === 'not_required';
    return {
      ok,
      status: !ok ? 'down' : smtpOk && !clamav.stale ? 'ok' : 'degraded',
      redis,
      db,
      smtp: { state, missing },
      clamav,
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.WORKER_DISABLE_HTTP === 'true') return;
    this.server = createServer((req, res) => {
      void (async () => {
        try {
          if (req.method !== 'GET') {
            res.writeHead(405).end();
          } else if (req.url === '/health' || req.url === '/health/live') {
            const h = req.url === '/health/live' ? { ok: true } : await this.health();
            res
              .writeHead(h.ok ? 200 : 503, { 'content-type': 'application/json' })
              .end(JSON.stringify(h));
          } else if (req.url === '/metrics' && this.config.get('METRICS_ENABLED')) {
            if (!this.authorized(req.headers.authorization)) {
              res.writeHead(401).end();
              return;
            }
            await this.collectQueueDepth().catch(() => undefined);
            const body = await this.metrics.registry.metrics();
            res.writeHead(200, { 'content-type': this.metrics.registry.contentType }).end(body);
          } else {
            res.writeHead(404).end();
          }
        } catch (err) {
          this.logger.error({ err: (err as Error).message }, 'metrics server xatosi');
          if (!res.headersSent) res.writeHead(500).end();
        }
      })();
    });
    const port = this.config.get('WORKER_METRICS_PORT');
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
    this.logger.info({ port }, 'metrics/health server');
  }

  async onApplicationShutdown(): Promise<void> {
    await new Promise<void>((resolve) =>
      this.server ? this.server.close(() => resolve()) : resolve(),
    );
  }
}
