import { Module } from '@nestjs/common';
import { BillingAdminController } from './billing-admin.controller';
import { BillingConfig } from './billing.config';
import { BillingController } from './billing.controller';
import { BillingJobsService } from './billing-jobs.service';
import { BillingQueryService } from './billing-query.service';
import { CheckoutService } from './checkout.service';
import { IdempotencyService } from './core/idempotency.service';
import { BillingEntitlementService } from './entitlement.service';
import { FiscalService } from './fiscal.service';
import { PaymentMethodsService } from './payment-methods.service';
import { PaymentsService } from './payments.service';
import { PromoService } from './promo.service';
import { ClickAdapter, OctoAdapter, PaymeAdapter, UzumAdapter } from './providers/adapters';
import { ClickMerchantClient } from './providers/click/click-merchant.client';
import { ClickShopService } from './providers/click/click-shop.service';
import { OctoClient } from './providers/octo/octo.client';
import { OctoWebhookService } from './providers/octo/octo-webhook.service';
import { PaymeMerchantService } from './providers/payme/payme-merchant.service';
import { PaymeSubscribeClient } from './providers/payme/payme-subscribe.client';
import { ProviderRegistry } from './providers/provider.registry';
import { UzumMerchantService } from './providers/uzum/uzum-merchant.service';
import { BillingRefundService } from './refund.service';
import { RenewalService } from './renewal.service';
import { SubscriptionLifecycle } from './subscription-lifecycle.service';
import { SubscriptionsService } from './subscriptions.service';
import { BillingWebhooksController } from './webhooks/billing-webhooks.controller';
import { PaymentEventStore } from './webhooks/payment-event.store';
import { BillingBodyParsers } from './webhooks/raw-body';

/**
 * Billing servislari (controller'larsiz): API `BillingModule` ham, worker (`billing` navbati — `BillingJobsService`)
 * ham shu modulni import qiladi — provayderlar grafi bitta joyda. `SettingsService`/`AuditService` global.
 */
@Module({
  providers: [
    BillingConfig,
    BillingEntitlementService,
    SubscriptionLifecycle,
    PromoService,
    IdempotencyService,
    FiscalService,
    PaymentsService,
    PaymentEventStore,
    PaymeSubscribeClient,
    ClickMerchantClient,
    OctoClient,
    PaymeAdapter,
    ClickAdapter,
    UzumAdapter,
    OctoAdapter,
    ProviderRegistry,
    PaymeMerchantService,
    ClickShopService,
    UzumMerchantService,
    OctoWebhookService,
    CheckoutService,
    SubscriptionsService,
    PaymentMethodsService,
    RenewalService,
    BillingRefundService,
    BillingJobsService,
    BillingQueryService,
  ],
  exports: [
    BillingConfig,
    BillingEntitlementService,
    SubscriptionLifecycle,
    PromoService,
    IdempotencyService,
    FiscalService,
    PaymentsService,
    PaymentEventStore,
    PaymeSubscribeClient,
    ClickMerchantClient,
    OctoClient,
    PaymeAdapter,
    ClickAdapter,
    UzumAdapter,
    OctoAdapter,
    ProviderRegistry,
    PaymeMerchantService,
    ClickShopService,
    UzumMerchantService,
    OctoWebhookService,
    CheckoutService,
    SubscriptionsService,
    PaymentMethodsService,
    RenewalService,
    BillingRefundService,
    BillingJobsService,
    BillingQueryService,
  ],
})
export class BillingCoreModule {}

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
