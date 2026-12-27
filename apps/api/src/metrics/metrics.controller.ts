import { Controller, Get, Header, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { Errors } from '../common/errors/app-exception';
import { GuestAllowed, Public } from '../common/decorators/auth.decorators';
import { safeEqual } from '../common/security/crypto.util';
import { AppConfig } from '../config/app-config.service';
import { MetricsService } from './metrics.service';

/**
 * Ichki monitoring endpointlari (/metrics, /health/details) uchun umumiy tekshiruv:
 * proksi orqali kelgan so'rov (X-Forwarded-For / CF-Connecting-IP / X-Real-IP) — 404; METRICS_TOKEN berilgan
 * bo'lsa (productionda majburiy) `Authorization: Bearer <token>` talab qilinadi — aks holda 404.
 */
export function assertInternalAccess(req: FastifyRequest, config: AppConfig): void {
  if (req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.headers['x-real-ip'])
    throw Errors.notFound();
  const token = config.get('METRICS_TOKEN');
  if (token) {
    const auth = req.headers.authorization ?? '';
    if (!safeEqual(auth, `Bearer ${token}`)) throw Errors.notFound();
  } else if (config.isProduction) {
    throw Errors.notFound();
  }
}

/**
 * Prometheus metrikalari. Faqat ichki tarmoqdan (Prometheus konteynerga to'g'ridan-to'g'ri ulanadi):
 * Traefik/Cloudflare orqali kelgan so'rov (X-Forwarded-For / CF-Connecting-IP bor) 404 oladi.
 * METRICS_TOKEN berilgan bo'lsa `Authorization: Bearer <token>` ham talab qilinadi.
 */
@ApiExcludeController()
@GuestAllowed()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async scrape(@Req() req: FastifyRequest): Promise<string> {
    if (!this.config.get('METRICS_ENABLED')) throw Errors.notFound();
    assertInternalAccess(req, this.config);
    return this.metrics.registry.metrics();
  }
}
