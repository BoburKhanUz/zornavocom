import { Injectable } from '@nestjs/common';
import { JOBS, type DiscoveryJob } from '@zornavo/shared';
import { DiscoveryJobsService } from '../../../api/src/discovery/discovery-jobs.service';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/**
 * discovery navbati: chartlar, co-occurrence qo'shnilar, Discover Weekly, oylik tinglovchilar, kesh teglari.
 * Bajaruvchi — API'ning `DiscoveryJobsService` i (API aynan shu jadvallar/Redis kalitlarini o'qiydi); worker'da
 * alohida chart/tavsiya mantiqi yo'q. Job nomi = `type`.
 */
@Injectable()
export class DiscoveryProcessor implements QueueProcessor {
  constructor(private readonly jobs: DiscoveryJobsService) {}

  private run = (d: DiscoveryJob) => this.jobs.run(d);

  handlers(): JobHandlers {
    return {
      [JOBS.chartsBuild]: this.run,
      [JOBS.recsNeighbours]: this.run,
      [JOBS.recsDiscoverWeekly]: this.run,
      [JOBS.artistsMonthlyListeners]: this.run,
      [JOBS.cacheInvalidate]: this.run,
    };
  }
}
