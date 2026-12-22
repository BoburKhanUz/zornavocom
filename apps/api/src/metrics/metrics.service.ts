import { Injectable } from '@nestjs/common';
import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from 'prom-client';

@Injectable()
export class MetricsService {
  readonly registry = new Registry();

  readonly httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP so\'rov davomiyligi (soniya)',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });

  readonly httpRequests = new Counter({
    name: 'http_requests_total',
    help: 'HTTP so\'rovlar soni',
    labelNames: ['method', 'route', 'status_code'] as const,
    registers: [this.registry],
  });

  readonly smsSent = new Counter({
    name: 'zornavo_sms_attempts_total',
    help: 'SMS yuborish urinishlari (provayder, natija)',
    labelNames: ['provider', 'status'] as const,
    registers: [this.registry],
  });

  /** Yuk tashlash: 503 OVERLOADED bilan rad etilgan so'rovlar (sabab: event_loop | in_flight). */
  readonly loadShed = new Counter({
    name: 'zornavo_load_shed_total',
    help: 'Yuk tashlash tufayli rad etilgan so\'rovlar',
    labelNames: ['reason'] as const,
    registers: [this.registry],
  });

  /** 1 — Turnstile (captcha) sozlangan, 0 — o'chiq (productionda alert). */
  readonly turnstileEnabled = new Gauge({
    name: 'zornavo_turnstile_enabled',
    help: 'Cloudflare Turnstile captcha yoqilganmi (1/0)',
    registers: [this.registry],
  });

  constructor() {
    this.registry.setDefaultLabels({ app: 'zornavo-api' });
    collectDefaultMetrics({ register: this.registry });
  }

  observe(method: string, route: string, status: number, seconds: number): void {
    const labels = { method, route, status_code: String(status) };
    this.httpDuration.observe(labels, seconds);
    this.httpRequests.inc(labels);
  }
}
