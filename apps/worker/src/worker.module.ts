import { Module } from '@nestjs/common';
import type { Logger } from 'pino';
import { RevocationModule } from '../../api/src/auth/revocation.service';
import { SecurityModule } from '../../api/src/common/security/security.module';
import { PrismaModule } from '../../api/src/prisma/prisma.module';
import { RedisModule } from '../../api/src/redis/redis.module';
import { SmsModule } from '../../api/src/sms/sms.module';
import { UsersService } from '../../api/src/users/users.service';
import { BILLING_ENGINE, BillingEngineNotIntegrated } from './billing/billing-engine';
import { BillingProcessor } from './billing/billing.processor';
import { ApiSharedModule } from './common/api-shared.module';
import { JobRunner, QUEUE_PROCESSORS, type QueueProcessor } from './common/job-runner';
import { createLogger, LOGGER } from './common/logger';
import { WorkerMetrics } from './common/metrics';
import { MetricsServer } from './common/metrics-server';
import { BULL_CONNECTION, createBullConnection, QueueService } from './common/queues';
import { SchedulerService } from './common/scheduler';
import { StorageService } from './common/storage.service';
import { WorkerConfigModule } from './config/worker-config.module';
import { WorkerConfig } from './config/worker-config.service';
import { ClamdScanner, DisabledScanner, MALWARE_SCANNER } from './media/clamav';
import { MediaProcessor } from './media/media.processor';
import { ChartBuilder } from './maintenance/charts';
import { OutboxDispatcher } from './maintenance/dispatcher';
import { MaintenanceProcessor } from './maintenance/maintenance.processor';
import { PartitionMaintenance } from './maintenance/partitions';
import { CoListeningRecommendations, RECOMMENDATIONS_ENGINE } from './maintenance/recommendations';
import { RetentionService } from './maintenance/retention';
import { StatsAggregator } from './maintenance/stats';
import { ExpoPushClient } from './notifications/expo-push';
import { Mailer } from './notifications/mailer';
import { NotificationsProcessor } from './notifications/notifications.processor';
import { PrivacyProcessor } from './privacy/privacy.processor';
import { RoyaltyCalculationService } from '../../api/src/royalty/royalty-calculation.service';
import { RoyaltyInputsRepository } from '../../api/src/royalty/royalty-inputs.repository';
import { ApiRoyaltyEngine } from './royalty/api-royalty-engine';
import { ROYALTY_ENGINE } from './royalty/royalty-engine';
import { RoyaltyProcessor } from './royalty/royalty.processor';
import { MeiliClient } from './search/meili.client';
import { SearchProcessor } from './search/search.processor';

const PROCESSORS = [MediaProcessor, SearchProcessor, NotificationsProcessor, RoyaltyProcessor, BillingProcessor, MaintenanceProcessor, PrivacyProcessor];

/**
 * Worker ilovasi (Nest standalone application context — HTTP API yo'q, faqat ichki /metrics va /health).
 * API modullari va servislari manba kodidan qayta ishlatiladi (PrismaService, SettingsService, SmsService,
 * UsersService.anonymize, FieldEncryptionService) — biznes mantiqi ikki joyda yozilmaydi.
 */
@Module({
  imports: [WorkerConfigModule, PrismaModule, RedisModule, SecurityModule, ApiSharedModule, RevocationModule, SmsModule],
  providers: [
    { provide: LOGGER, inject: [WorkerConfig], useFactory: (c: WorkerConfig) => createLogger(c.get('LOG_LEVEL')) },
    {
      provide: BULL_CONNECTION,
      inject: [WorkerConfig],
      useFactory: (c: WorkerConfig) => createBullConnection(c.get('REDIS_URL')),
    },
    {
      provide: MALWARE_SCANNER,
      inject: [WorkerConfig, LOGGER],
      useFactory: (c: WorkerConfig, log: Logger) => {
        if (!c.get('CLAMAV_HOST')) {
          log.warn('CLAMAV_HOST berilmagan — antivirus tekshiruvi o\'chiq (faqat dev/test)');
          return new DisabledScanner();
        }
        return new ClamdScanner(c.get('CLAMAV_HOST'), c.get('CLAMAV_PORT'), c.get('CLAMAV_TIMEOUT_MS'));
      },
    },
    UsersService,
    WorkerMetrics,
    QueueService,
    StorageService,
    ExpoPushClient,
    Mailer,
    MeiliClient,
    OutboxDispatcher,
    StatsAggregator,
    ChartBuilder,
    PartitionMaintenance,
    RetentionService,
    { provide: RECOMMENDATIONS_ENGINE, useClass: CoListeningRecommendations },
    // Integratsiya nuqtalari: royalti — API RoyaltyCalculationService (W5); billing — hali ulanmagan (billing-engine.ts).
    RoyaltyInputsRepository,
    RoyaltyCalculationService,
    { provide: ROYALTY_ENGINE, useClass: ApiRoyaltyEngine },
    { provide: BILLING_ENGINE, useClass: BillingEngineNotIntegrated },
    ...PROCESSORS,
    {
      provide: QUEUE_PROCESSORS,
      inject: PROCESSORS,
      useFactory: (...processors: QueueProcessor[]) => processors,
    },
    JobRunner,
    SchedulerService,
    MetricsServer,
  ],
  exports: [QueueService, JobRunner],
})
export class WorkerModule {}
