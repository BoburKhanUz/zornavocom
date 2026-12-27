import { Injectable, Logger } from '@nestjs/common';
import { JOBS, QUEUES, type NotificationJob, type PrivacyJob } from '@zornavo/shared';
import { QueueProducer } from '../queues/queue-producer.service';

/**
 * Tinglovchi modullarining navbatlari (`notifications` → `deliver`, `privacy` → `export`/`delete`). Sxema, jobId
 * (`notif-<id>`, `privacy-<requestId>`) va sozlamalar — yagona kontrakt (`@zornavo/shared` worker-jobs) orqali
 * `QueueProducer` da; worker xuddi shu sxema bilan parse qiladi.
 */
@Injectable()
export class ListenerQueuesService {
  private readonly logger = new Logger(ListenerQueuesService.name);

  constructor(private readonly producer: QueueProducer) {}

  async notification(job: NotificationJob): Promise<void> {
    await this.producer.add(JOBS.deliverNotification, job);
  }

  /** O'chirish — `notBefore` gacha kechiktiriladi (foydalanuvchi shu muddatda bekor qila oladi). */
  async privacy(job: PrivacyJob): Promise<void> {
    const delay = Math.max(0, new Date(job.notBefore).getTime() - Date.now());
    await this.producer.add(job.type === 'export' ? JOBS.privacyExport : JOBS.privacyDelete, job, {
      delay,
    });
  }

  /** Bekor qilingan o'chirish so'rovi: kechiktirilgan job olib tashlanadi (worker baribir statusni tekshiradi). */
  async cancelPrivacy(requestId: string): Promise<void> {
    const job = await this.producer.getJob(QUEUES.privacy, `privacy-${requestId}`);
    await job
      ?.remove()
      .catch((err: unknown) =>
        this.logger.warn({ err, requestId }, 'privacy job olib tashlanmadi'),
      );
  }
}
