/**
 * Royalti CLI (ops/worker uchun). Misollar:
 *   node dist/royalty/cli.js open --month 2026-11
 *   node dist/royalty/cli.js sync-revenue --month 2026-11
 *   node dist/royalty/cli.js calculate --month 2026-11 [--actor <userId>]   # run yaratadi va darhol bajaradi
 *   node dist/royalty/cli.js execute --run <runId>                          # worker: navbatdagi run'ni bajarish
 *   node dist/royalty/cli.js verify --run <runId>                           # qayta hisob, xesh/natija solishtirish
 * Chiqish: bitta JSON satr (stdout). Xato — exit code 1.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { RevenueRecognitionService } from './revenue-recognition.service';
import { RoyaltyCalculationService } from './royalty-calculation.service';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const cmd = process.argv[2];
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const calc = app.get(RoyaltyCalculationService);
    const revenue = app.get(RevenueRecognitionService);
    const need = (n: string) => {
      const v = arg(n);
      if (!v) throw new Error(`--${n} kerak`);
      return v;
    };
    let out: unknown;
    switch (cmd) {
      case 'open':
        out = await calc.ensurePeriod(need('month'));
        break;
      case 'sync-revenue': {
        const p = await calc.ensurePeriod(need('month'));
        out = await revenue.syncPeriod(p.id, arg('actor') ?? null);
        break;
      }
      case 'calculate': {
        const p = await calc.ensurePeriod(need('month'));
        const run = await calc.createRun(p.id, arg('actor') ?? null);
        out = await calc.execute(run.id);
        break;
      }
      case 'execute':
        out = await calc.execute(need('run'));
        break;
      case 'verify':
        out = await calc.verify(need('run'));
        break;
      default:
        throw new Error('Buyruq: open | sync-revenue | calculate | execute | verify');
    }
    process.stdout.write(
      `${JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}\n`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
});
