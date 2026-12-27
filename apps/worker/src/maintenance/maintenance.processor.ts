import { Injectable } from '@nestjs/common';
import { JOBS } from '@zornavo/shared';
import { SmsDeliveryService } from '../../../api/src/sms/sms-delivery.service';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';
import { OutboxDispatcher } from './dispatcher';
import { PartitionMaintenance } from './partitions';
import { RetentionService } from './retention';
import { StatsAggregator } from './stats';

/**
 * maintenance navbati: outbox dispatcher, kunlik statistika, partitsiyalar, saqlash muddatlari, GC, SMS DLR solishtirish.
 * Chartlar, tavsiyalar va oylik tinglovchilar — `discovery` navbatida (API DiscoveryJobsService).
 */
@Injectable()
export class MaintenanceProcessor implements QueueProcessor {
  constructor(
    private readonly dispatcher: OutboxDispatcher,
    private readonly stats: StatsAggregator,
    private readonly partitions: PartitionMaintenance,
    private readonly retention: RetentionService,
    private readonly smsDelivery: SmsDeliveryService,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.dispatchOutbox]: () => this.dispatcher.run(),
      [JOBS.aggregateDailyStats]: (d) => this.stats.aggregate(d.date),
      [JOBS.ensurePartitions]: (d, ctx) =>
        this.partitions.ensure(d.monthsAhead, () => ctx.workDir()),
      [JOBS.retention]: (d) => this.retention.retention(d.dryRun),
      [JOBS.expireDownloads]: () => this.retention.expireDownloads(),
      [JOBS.staleUploadsGc]: (d) => this.retention.staleUploadsGc(d.dryRun),
      // OnlineGroup webhook'i kelmay qolgan xabarlar (docs/SMS.md): `GET /v1/sms/{id}` bilan solishtirish.
      [JOBS.smsReconcile]: (d) => this.smsDelivery.reconcileOnlineGroup({ limit: d.limit }),
    };
  }
}
