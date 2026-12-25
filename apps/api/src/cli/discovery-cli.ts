/**
 * Kashfiyot CLI (worker cron yoki qo'lda):
 *   node dist/cli/discovery-cli.js reindex [track|album|artist|playlist]
 *   node dist/cli/discovery-cli.js charts <daily|weekly|monthly> [YYYY-MM-DD]
 *   node dist/cli/discovery-cli.js recs [kunlar]
 *   node dist/cli/discovery-cli.js discover-weekly
 *   node dist/cli/discovery-cli.js monthly-listeners
 *   node dist/cli/discovery-cli.js job <search-index|discovery> '<json payload>'
 * Muhit o'zgaruvchilari API bilan bir xil (DATABASE_URL, REDIS_URL, MEILI_*).
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  CHART_PERIODS,
  DISCOVERY_QUEUE,
  SEARCH_ENTITIES,
  type ChartPeriod,
  type SearchEntity,
} from '@zornavo/shared';
import { AppModule } from '../app.module';
import { validateEnv } from '../config/env.schema';
import { DiscoveryJobsService } from '../discovery/discovery-jobs.service';
import { SearchIndexService } from '../search/search-index.service';

const USAGE = `Foydalanish: discovery-cli <reindex [entity] | charts <period> [date] | recs [days] | discover-weekly | monthly-listeners | job <queue> '<json>'>`;

export async function runCli(argv: string[]): Promise<unknown> {
  const [cmd, a1, a2] = argv;
  if (!cmd) throw new Error(USAGE);
  validateEnv(process.env);
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const jobs = app.get(DiscoveryJobsService);
    switch (cmd) {
      case 'reindex': {
        if (a1 && !(SEARCH_ENTITIES as readonly string[]).includes(a1))
          throw new Error(`Noma'lum entity: ${a1}`);
        return await app.get(SearchIndexService).reindexAll(a1 as SearchEntity | undefined);
      }
      case 'charts': {
        if (!a1 || !(CHART_PERIODS as readonly string[]).includes(a1)) throw new Error(USAGE);
        return await jobs.run({ type: 'charts.build', period: a1 as ChartPeriod, date: a2 });
      }
      case 'recs':
        return await jobs.run({ type: 'recs.neighbours', days: a1 ? Number(a1) : undefined });
      case 'discover-weekly':
        return await jobs.run({ type: 'recs.discover_weekly' });
      case 'monthly-listeners':
        return await jobs.run({ type: 'artists.monthly_listeners' });
      case 'job':
        if (!a1 || !a2) throw new Error(USAGE);
        return await jobs.handle(a1 === 'discovery' ? DISCOVERY_QUEUE : a1, JSON.parse(a2));
      default:
        throw new Error(USAGE);
    }
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  runCli(process.argv.slice(2))
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result ?? null)}\n`);
      process.exit(0);
    })
    .catch((err: unknown) => {
      process.stderr.write(`${(err as Error).message}\n`);
      process.exit(1);
    });
}
