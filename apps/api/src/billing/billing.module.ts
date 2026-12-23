import { Module } from '@nestjs/common';
import { BillingAdminController } from './billing-admin.controller';
import { BillingCoreModule } from './billing-core.module';
import { BillingController } from './billing.controller';
import { BillingWebhooksController } from './webhooks/billing-webhooks.controller';
import { BillingBodyParsers } from './webhooks/raw-body';

export { BillingCoreModule } from './billing-core.module';

/**
 * Billing: Premium obunalar, to'lov provayderlari (Payme, Click, Uzum, Octo), webhook'lar, huquqlar (entitlement),
 * qaytarishlar, fiskal cheklar va `billing` navbati job'lari. Batafsil: `src/billing/README.md`.
 *
 * Boshqa modullar uchun eksport: `BillingEntitlementService.getEntitlement(userId)` (streaming, skip, reklama,
 * offline), `BillingRefundService` (admin), `BillingJobsService` (worker).
 */
@Module({
  imports: [BillingCoreModule],
  controllers: [BillingController, BillingWebhooksController, BillingAdminController],
  // Webhook xom tanasi (Fastify) — faqat HTTP ilovada.
  providers: [BillingBodyParsers],
  exports: [BillingCoreModule],
})
export class BillingModule {}
