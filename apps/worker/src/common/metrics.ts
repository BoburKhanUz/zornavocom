import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram } from 'prom-client';
import { MetricsService } from '../../../api/src/metrics/metrics.service';

/**
 * Worker metrikalari. API'ning `MetricsService` reyestri ishlatiladi (SmsService o'z `zornavo_sms_attempts_total`
 * hisoblagichini shunga yozadi); `app` yorlig'i `zornavo-worker`.
 */
@Injectable()
export class WorkerMetrics {
  readonly registry;

  readonly jobs: Counter<'queue' | 'job' | 'status'>;
  readonly jobDuration: Histogram<'queue' | 'job'>;
  readonly deadLetters: Counter<'queue' | 'job'>;
  readonly queueJobs: Gauge<'queue' | 'state'>;
  readonly mediaProcessed: Counter<'kind' | 'result'>;
  readonly mediaRejected: Counter<'reason'>;
  readonly malwareDetected: Counter<never>;
  readonly notificationsSent: Counter<'channel' | 'status'>;
  readonly searchDocuments: Counter<'index' | 'op'>;
  readonly retentionRows: Counter<'table' | 'action'>;

  constructor(base: MetricsService) {
    this.registry = base.registry;
    this.registry.setDefaultLabels({ app: 'zornavo-worker' });
    const registers = [this.registry];
    this.jobs = new Counter({
      name: 'zornavo_worker_jobs_total',
      help: 'Bajarilgan vazifalar (navbat, vazifa, natija: completed|failed|retry|dead)',
      labelNames: ['queue', 'job', 'status'] as const,
      registers,
    });
    this.jobDuration = new Histogram({
      name: 'zornavo_worker_job_duration_seconds',
      help: 'Vazifa bajarilish vaqti (soniya)',
      labelNames: ['queue', 'job'] as const,
      buckets: [0.05, 0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 600, 1800],
      registers,
    });
    this.deadLetters = new Counter({
      name: 'zornavo_worker_dead_letter_total',
      help: 'Barcha urinishlari tugab dead-letter navbatiga o\'tgan vazifalar',
      labelNames: ['queue', 'job'] as const,
      registers,
    });
    this.queueJobs = new Gauge({
      name: 'zornavo_worker_queue_jobs',
      help: 'Navbatdagi vazifalar soni holat bo\'yicha (scrape paytida o\'qiladi)',
      labelNames: ['queue', 'state'] as const,
      registers,
    });
    this.mediaProcessed = new Counter({
      name: 'zornavo_media_processed_total',
      help: 'Qayta ishlangan media fayllar (tur, natija)',
      labelNames: ['kind', 'result'] as const,
      registers,
    });
    this.mediaRejected = new Counter({
      name: 'zornavo_media_rejected_total',
      help: 'Rad etilgan yuklamalar (sabab)',
      labelNames: ['reason'] as const,
      registers,
    });
    this.malwareDetected = new Counter({ name: 'zornavo_media_malware_detected_total', help: 'ClamAV topgan zararli fayllar', registers });
    this.notificationsSent = new Counter({
      name: 'zornavo_notifications_sent_total',
      help: 'Bildirishnoma yetkazish urinishlari (kanal, natija)',
      labelNames: ['channel', 'status'] as const,
      registers,
    });
    this.searchDocuments = new Counter({
      name: 'zornavo_search_documents_total',
      help: 'Meilisearch indeksiga yuborilgan hujjatlar (indeks, amal)',
      labelNames: ['index', 'op'] as const,
      registers,
    });
    this.retentionRows = new Counter({
      name: 'zornavo_retention_rows_total',
      help: 'Saqlash muddati tugab o\'chirilgan/tozalangan qatorlar',
      labelNames: ['table', 'action'] as const,
      registers,
    });
  }
}
