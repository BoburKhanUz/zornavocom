import { Injectable } from '@nestjs/common';
import { DISCOVERY_QUEUE, discoveryJobSchema, SEARCH_INDEX_QUEUE, type DiscoveryJob } from '@zornavo/shared';
import { ChartsService } from '../charts/charts.service';
import { NeighboursStore } from '../recommendations/neighbours.store';
import { RecommendationsService } from '../recommendations/recommendations.service';
import { SearchIndexService } from '../search/search-index.service';
import { DiscoveryCacheService } from './common/discovery-cache.service';

/**
 * Worker vazifalari dispetcheri (`search-index` va `discovery` navbatlari). Worker yo API kontekstini
 * (`NestFactory.createApplicationContext(AppModule)`) ochib `handle()` ni chaqiradi, yoki CLI'ni ishga tushiradi:
 * `node apps/api/dist/cli/discovery-cli.js job <queue> '<json>'`. Payload shared Zod sxemasi bilan tekshiriladi.
 */
@Injectable()
export class DiscoveryJobsService {
  constructor(
    private readonly index: SearchIndexService,
    private readonly charts: ChartsService,
    private readonly neighbours: NeighboursStore,
    private readonly recs: RecommendationsService,
    private readonly cache: DiscoveryCacheService,
  ) {}

  async handle(queue: string, data: unknown): Promise<unknown> {
    if (queue === SEARCH_INDEX_QUEUE) return this.index.handleJob(data);
    if (queue === DISCOVERY_QUEUE) return this.run(discoveryJobSchema.parse(data));
    throw new Error(`Noma'lum navbat: ${queue}`);
  }

  async run(job: DiscoveryJob): Promise<unknown> {
    switch (job.type) {
      case 'charts.build':
        return this.charts.build(job.period, job.date);
      case 'recs.neighbours':
        return this.neighbours.compute(job.days);
      case 'recs.discover_weekly':
        return this.recs.runDiscoverWeekly(job.userIds);
      case 'artists.monthly_listeners':
        return this.recs.updateMonthlyListeners();
      case 'cache.invalidate':
        await this.cache.invalidate(job.tags);
        return { invalidated: job.tags.length };
    }
  }
}
