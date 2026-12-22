import { Injectable, Optional } from '@nestjs/common';
import { Counter } from 'prom-client';
import { MetricsService } from '../metrics/metrics.service';

/**
 * SMS yetkazish metrikalari (MetricsService registriga qo'shiladi, /metrics da ko'rinadi).
 *  - `zornavo_sms_delivery_events_total{provider,status,error_code}` — webhook/polling holatlari;
 *    delivery rate = delivered / (delivered + failed + expired).
 *  - `zornavo_sms_segments_total{provider,encoding}` — yuborilgan segmentlar (narx).
 *  - `zornavo_sms_webhook_rejected_total{provider,reason}` — imzo/IP/format bo'yicha rad etilgan webhooklar.
 */
@Injectable()
export class SmsMetrics {
  readonly deliveryEvents?: Counter<'provider' | 'status' | 'error_code'>;
  readonly segments?: Counter<'provider' | 'encoding'>;
  readonly webhookRejected?: Counter<'provider' | 'reason'>;

  constructor(@Optional() metrics?: MetricsService) {
    if (!metrics) return;
    const registers = [metrics.registry];
    this.deliveryEvents = new Counter({
      name: 'zornavo_sms_delivery_events_total',
      help: 'SMS yetkazish holatlari (provayder, holat, xato kodi)',
      labelNames: ['provider', 'status', 'error_code'] as const,
      registers,
    });
    this.segments = new Counter({
      name: 'zornavo_sms_segments_total',
      help: 'Yuborilgan SMS segmentlari (provayder, kodlash)',
      labelNames: ['provider', 'encoding'] as const,
      registers,
    });
    this.webhookRejected = new Counter({
      name: 'zornavo_sms_webhook_rejected_total',
      help: 'Rad etilgan SMS webhook so\'rovlari (sabab)',
      labelNames: ['provider', 'reason'] as const,
      registers,
    });
  }
}
