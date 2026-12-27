import './instrument';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { Logger } from 'pino';
import { LOGGER, PinoNestLogger } from './common/logger';
import { WorkerModule } from './worker.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  const logger = app.get<Logger>(LOGGER);
  app.useLogger(new PinoNestLogger(logger));
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  await app.init();
  logger.info({ pid: process.pid }, 'zornavo-worker ishga tushdi');
  process.on('unhandledRejection', (err) =>
    logger.error({ err: (err as Error)?.message }, 'unhandledRejection'),
  );
}

bootstrap().catch((err) => {
  console.error('Worker ishga tushmadi:', err instanceof Error ? err.message : err);
  process.exit(1);
});
