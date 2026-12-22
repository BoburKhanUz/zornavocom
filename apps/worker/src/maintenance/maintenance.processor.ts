import { Inject, Injectable } from '@nestjs/common';
import { JOBS } from '@zornavo/shared';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';
import { ChartBuilder } from './charts';
import { OutboxDispatcher } from './dispatcher';
import { PartitionMaintenance } from './partitions';
import { RECOMMENDATIONS_ENGINE, type RecommendationsEngine } from './recommendations';
import { RetentionService } from './retention';
import { StatsAggregator, utcDay } from './stats';

/** maintenance navbati: outbox dispatcher, statistika, chartlar, tavsiyalar, partitsiyalar, saqlash muddatlari, GC. */
@Injectable()
export class MaintenanceProcessor implements QueueProcessor {
  constructor(
    private readonly dispatcher: OutboxDispatcher,
    private readonly stats: StatsAggregator,
    private readonly charts: ChartBuilder,
    private readonly partitions: PartitionMaintenance,
    private readonly retention: RetentionService,
    @Inject(RECOMMENDATIONS_ENGINE) private readonly recommendations: RecommendationsEngine,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.dispatchOutbox]: () => this.dispatcher.run(),
      [JOBS.aggregateDailyStats]: (d) => this.stats.aggregate(d.date),
      [JOBS.chartSnapshot]: (d) => this.charts.snapshot(d.period, d.date),
      [JOBS.recommendationsNightly]: (d) => this.recommendations.runNightly(utcDay(d.date).day),
      [JOBS.ensurePartitions]: (d, ctx) => this.partitions.ensure(d.monthsAhead, () => ctx.workDir()),
      [JOBS.retention]: (d) => this.retention.retention(d.dryRun),
      [JOBS.expireDownloads]: () => this.retention.expireDownloads(),
      [JOBS.staleUploadsGc]: (d) => this.retention.staleUploadsGc(d.dryRun),
    };
  }
}
