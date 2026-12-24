import { Module } from '@nestjs/common';
import { BillingConfig } from './billing.config';
import { BillingJobsService } from './billing-jobs.service';
import { BillingQueryService } from './billing-query.service';
import { CheckoutService } from './checkout.service';
import { IdempotencyService } from './core/idempotency.service';
import { BillingEntitlementService } from './entitlement.service';
import { FiscalService } from './fiscal.service';
import { PaymentMethodsService } from './payment-methods.service';
import { PaymentPurposeRegistry } from './payment-purpose.registry';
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
import { PaymentEventStore } from './webhooks/payment-event.store';
import { WelcomeTrialModule } from './welcome-trial.service';

/**
 * Billing servislari (controller'larsiz): API `BillingModule` ham, worker (`billing` navbati — `BillingJobsService`)
 * ham shu modulni import qiladi — provayderlar grafi bitta joyda. `SettingsService`/`AuditService` global.
 * Alohida faylda: worker controller'larni (va ularning `@nestjs/swagger` kabi faqat API bog'liqliklarini)
 * yuklamasligi kerak — worker prod image'ida ular yo'q (`worker-import-graph.spec.ts`).
 */
@Module({
  imports: [WelcomeTrialModule],
  providers: [
    BillingConfig,
    BillingEntitlementService,
    SubscriptionLifecycle,
    PromoService,
    IdempotencyService,
    FiscalService,
    PaymentPurposeRegistry,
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
    PaymentPurposeRegistry,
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
    WelcomeTrialModule,
  ],
})
export class BillingCoreModule {}
