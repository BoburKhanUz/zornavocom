import { Controller, Get, Header, HttpStatus, Inject, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import Redis from 'ioredis';
import { GuestAllowed, Public } from '../common/decorators/auth.decorators';
import { AppConfig } from '../config/app-config.service';
import { assertInternalAccess } from '../metrics/metrics.controller';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';

@ApiTags('health')
@Public()
@SkipThrottle()
@GuestAllowed()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly config: AppConfig,
  ) {}

  private async probe() {
    const [db, redis] = await Promise.all([
      timed(() => this.prisma.$queryRaw`SELECT 1`),
      timed(() => this.redis.ping()),
    ]);
    return { ok: db.ok && redis.ok, db, redis };
  }

  /** Ommaviy: faqat holat (`ok` | `degraded`). Biri ishlamasa 503. Tafsilotlar — /health/details. */
  @Get()
  @Header('Cache-Control', 'no-store')
  async check(@Res({ passthrough: true }) reply: FastifyReply) {
    const { ok } = await this.probe();
    void reply.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'degraded' };
  }

  /** Ichki: DB/Redis kechikishi va uptime. /metrics kabi himoyalangan (METRICS_TOKEN, proksi orqali — 404). */
  @Get('details')
  @Header('Cache-Control', 'no-store')
  async details(@Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    assertInternalAccess(req, this.config);
    const { ok, db, redis } = await this.probe();
    void reply.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: ok ? 'ok' : 'degraded',
      checks: { database: db, redis },
      uptimeSec: Math.round(process.uptime()),
    };
  }

  /** Jarayon tirikmi (liveness) — tashqi xizmatlarni tekshirmaydi. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }
}

async function timed(fn: () => Promise<unknown>): Promise<{ ok: boolean; latencyMs: number }> {
  const started = Date.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
    return { ok: true, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  }
}
