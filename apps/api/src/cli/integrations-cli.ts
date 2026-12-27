/**
 * Integratsiyalar seyfi CLI:
 *   node dist/cli/integrations-cli.js legacy-migrate [--dry-run] [--purge]
 * Eski maydon nomlaridagi qatorlarni (payments.uzum: terminalId/apiKey/webhookSecret; payments.card: publishableKey/
 * secretKey/webhookSecret) yangi maydonlarga ko'chiradi va qaysilarini admin qayta kiritishi kerakligini chiqaradi.
 * Natijada faqat integratsiya/maydon NOMLARI — qiymatlar hech qachon. Muhit o'zgaruvchilari API bilan bir xil.
 * Xuddi shu ko'chirish API ishga tushishida ham bajariladi (`INTEGRATIONS_LEGACY_MIGRATION=off` — o'chirish).
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { validateEnv } from '../config/env.schema';
import {
  IntegrationLegacyMigrationService,
  type LegacyMigrationReport,
} from '../integrations/legacy-vault-migration';

const USAGE = 'Foydalanish: integrations-cli legacy-migrate [--dry-run] [--purge]';

export async function runIntegrationsCli(argv: string[]): Promise<LegacyMigrationReport> {
  const [cmd, ...flags] = argv;
  if (cmd !== 'legacy-migrate') throw new Error(USAGE);
  const unknown = flags.filter((f) => f !== '--dry-run' && f !== '--purge');
  if (unknown.length) throw new Error(USAGE);
  validateEnv(process.env);
  // Kontekst ishga tushganda boot-ko'chirish bajarilmasin (dry-run ma'nosiz bo'lardi) — faqat quyidagi chaqiruv.
  process.env.INTEGRATIONS_LEGACY_MIGRATION = 'off';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    return await app
      .get(IntegrationLegacyMigrationService)
      .run({ dryRun: flags.includes('--dry-run'), purge: flags.includes('--purge') });
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  runIntegrationsCli(process.argv.slice(2))
    .then((report) => {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      process.exit(report.findings.some((f) => f.needsReentry) ? 2 : 0);
    })
    .catch((err: unknown) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
