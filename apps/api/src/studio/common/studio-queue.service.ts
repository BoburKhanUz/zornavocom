import { Injectable, Logger } from '@nestjs/common';
import type { DocumentsJob, MediaProcessingJob } from '@zornavo/shared';
import { QueueProducer } from '../../queues/queue-producer.service';

/**
 * Studio → worker navbatlari: `media-processing` (`validate-upload`, `transcode-release`, `transcode-track-revision`)
 * va `documents` (`contract-pdf`). Payload, navbat va standart sozlamalar — yagona kontrakt (`QueueProducer`);
 * `jobId` — idempotentlik (bir xil vazifa ikki marta navbatga tushmaydi).
 */
@Injectable()
export class StudioQueueService {
  private readonly logger = new Logger(StudioQueueService.name);

  constructor(private readonly producer: QueueProducer) {}

  async media(job: MediaProcessingJob, jobId: string): Promise<string> {
    const id = await this.producer.add(job.type, job as never, { jobId });
    this.logger.log({ type: job.type, jobId }, 'Vazifa navbatga qo\'shildi');
    return id ?? jobId;
  }

  async documents(job: DocumentsJob, jobId: string): Promise<string> {
    return (await this.producer.add(job.type, job, { jobId })) ?? jobId;
  }
}
