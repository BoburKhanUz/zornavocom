import { Module } from '@nestjs/common';
import { AuditModule } from '../../api/src/audit/audit.module';
import { RevocationModule } from '../../api/src/auth/revocation.service';
import { BillingCoreModule } from '../../api/src/billing/billing-core.module';
import { SecurityModule } from '../../api/src/common/security/security.module';
import { PresaleAccessModule } from '../../api/src/presale/presale-access.module';
import { PresaleCoreModule } from '../../api/src/presale/presale-core.module';
import { PrismaModule } from '../../api/src/prisma/prisma.module';
import { RedisModule } from '../../api/src/redis/redis.module';
import { SmsCoreModule } from '../../api/src/sms/sms-core.module';
import { UsersService } from '../../api/src/users/users.service';
import { BillingProcessor } from './billing/billing.processor';
import { ApiSharedModule } from './common/api-shared.module';
import { JobRunner, QUEUE_PROCESSORS, type QueueProcessor } from './common/job-runner';
import { createLogger, LOGGER } from './common/logger';
import { WorkerMetrics } from './common/metrics';
import { MetricsServer } from './common/metrics-server';
import { SchedulerService } from './common/scheduler';
import { StorageService } from './common/storage.service';
import { WorkerConfigModule } from './config/worker-config.module';
import { WorkerConfig } from './config/worker-config.service';
import { DiscoveryProcessor } from './discovery/discovery.processor';
import { DomainEventsProcessor } from './domain-events/domain-events.processor';
import { MailProcessor } from './mail/mail.processor';
import { SmtpHealthService } from './mail/smtp-health';
import { MALWARE_SCANNER } from './media/clamav';
import { ClamavService } from './media/clamav.service';
import { MediaProcessor } from './media/media.processor';
import { OutboxDispatcher } from './maintenance/dispatcher';
import { MaintenanceProcessor } from './maintenance/maintenance.processor';
import { PartitionMaintenance } from './maintenance/partitions';
import { RetentionService } from './maintenance/retention';
import { StatsAggregator } from './maintenance/stats';
import { ExpoPushClient } from './notifications/expo-push';
import { TelegramSender } from './notifications/telegram-sender';
import { Mailer } from './notifications/mailer';
import { NotificationsProcessor } from './notifications/notifications.processor';
import { PresaleProcessor } from './presale/presale.processor';
import { PrivacyProcessor } from './privacy/privacy.processor';
import { PlatformShareNoticeService } from '../../api/src/royalty/platform-share-notice.service';
import { PlatformShareService } from '../../api/src/royalty/platform-share.service';
import { RoyaltyCalculationService } from '../../api/src/royalty/royalty-calculation.service';
import { RoyaltyInputsRepository } from '../../api/src/royalty/royalty-inputs.repository';
import { ApiRoyaltyEngine } from './royalty/api-royalty-engine';
import { ROYALTY_ENGINE } from './royalty/royalty-engine';
import { RoyaltyProcessor } from './royalty/royalty.processor';
import { SearchProcessor } from './search/search.processor';

const PROCESSORS = [
  MediaProcessor,
  SearchProcessor,
  NotificationsProcessor,
  RoyaltyProcessor,
  BillingProcessor,
  MaintenanceProcessor,
  PrivacyProcessor,
  DiscoveryProcessor,
  DomainEventsProcessor,
  MailProcessor,
  PresaleProcessor,
];

/**
 * Worker ilovasi (Nest standalone application context — HTTP API yo'q, faqat ichki /metrics va /health).
 * Navbat kontrakti — `@zornavo/shared` (contracts/worker-jobs): har bir job nomiga bitta sxema, bitta handler.
 * Biznes mantiqi API manba kodidan qayta ishlatiladi (PrismaService, SettingsService, SmsService, UsersService.anonymize,
 * NotificationsService, SearchIndexService, DiscoveryJobsService, BillingJobsService, IntegrationConfigService).
 */
@Module({
  imports: [
    WorkerConfigModule,
    PrismaModule,
    RedisModule,
    SecurityModule,
    AuditModule,
    ApiSharedModule,
    RevocationModule,
    SmsCoreModule,
    BillingCoreModule,
    PresaleAccessModule,
    PresaleCoreModule,
  ],
  providers: [
    {
      provide: LOGGER,
      inject: [WorkerConfig],
      useFactory: (c: WorkerConfig) => createLogger(c.get('LOG_LEVEL')),
    },
    // Antivirus: CLAMAV_MODE=daemon|ondemand (docs/CLAMAV.md) — skaner va clamd hayot sikli ClamavService'da.
    ClamavService,
    {
      provide: MALWARE_SCANNER,
      inject: [ClamavService],
      useFactory: (c: ClamavService) => c.scanner,
    },
    UsersService,
    WorkerMetrics,
    StorageService,
    ExpoPushClient,
    TelegramSender,
    Mailer,
    SmtpHealthService,
    OutboxDispatcher,
    StatsAggregator,
    PartitionMaintenance,
    RetentionService,
    // Royalti dvigateli — API RoyaltyCalculationService (W5) ga bog'langan (api-royalty-engine.ts).
    RoyaltyInputsRepository,
    PlatformShareService,
    PlatformShareNoticeService,
    RoyaltyCalculationService,
    { provide: ROYALTY_ENGINE, useClass: ApiRoyaltyEngine },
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
  exports: [JobRunner],
})
export class WorkerModule {}
