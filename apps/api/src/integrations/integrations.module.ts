import { Global, Module } from '@nestjs/common';
import { INTEGRATIONS_ENV, IntegrationConfigService } from './integration-config.service';
import {
  INTEGRATIONS_FETCH,
  INTEGRATIONS_SMTP_PROBE,
  IntegrationTesterService,
} from './integration-tester.service';
import { IntegrationVaultService } from './integration-vault.service';
import { IntegrationsController } from './integrations.controller';
import { IntegrationLegacyMigrationService } from './legacy-vault-migration';
import { smtpProbe } from './smtp-probe';

/**
 * Integratsiyalar seyfi. Global: istalgan provayder (SMS, to'lov, auth, bildirishnoma) `IntegrationConfigService`ni
 * import qilmasdan inject qila oladi; ApprovalService esa `IntegrationVaultService` orqali tasdiqlangan o'zgarishni qo'llaydi.
 */
@Global()
@Module({
  controllers: [IntegrationsController],
  providers: [
    { provide: INTEGRATIONS_ENV, useValue: process.env },
    {
      provide: INTEGRATIONS_FETCH,
      useValue: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
    },
    { provide: INTEGRATIONS_SMTP_PROBE, useValue: smtpProbe },
    IntegrationConfigService,
    IntegrationTesterService,
    IntegrationVaultService,
    // Eski (payments.uzum/card) seyf qatorlarini ishga tushishda ko'chirish/belgilash — faqat API'da.
    IntegrationLegacyMigrationService,
  ],
  exports: [IntegrationConfigService, IntegrationVaultService, IntegrationLegacyMigrationService],
})
export class IntegrationsModule {}
