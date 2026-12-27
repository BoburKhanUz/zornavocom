import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module';
import { PresaleJobsService } from './presale-jobs.service';
import { PresaleLedgerService } from './presale-ledger.service';
import { PresalePaymentsHandler } from './presale-payments.handler';
import { PresaleRefundService } from './presale-refund.service';
import { PresaleStoreRefundsService } from './presale-store-refunds.service';
import { AppleAppStoreClient } from './store/apple-app-store.client';
import { GooglePlayClient } from './store/google-play.client';
import { GooglePushAuthVerifier } from './store/google-rtdn';

/**
 * Presale yadrosi (controller'larsiz): API ham, worker (`presale` navbati) ham import qiladi.
 * `PresalePaymentsHandler` billing'ga `payments.purpose = presale` ishlovchisi sifatida ro'yxatdan o'tadi — provayder
 * callback'i qaysi jarayonda kelmasin (API webhook yoki worker kuzatuvi), xarid bir xil ochiladi.
 * Do'kon klientlari va do'kon qaytarishlari (App Store / Google Play bildirishnomalari, worker `voidedpurchases`
 * zaxirasi) ham shu yerda — API ham, worker ham bir xil nusxadan foydalanadi.
 * Global bog'liqliklar: Prisma, Settings, Audit, Notifications, QueueProducer, PresaleConfig (`PresaleAccessModule`).
 */
const STORE = [
  AppleAppStoreClient,
  GooglePlayClient,
  GooglePushAuthVerifier,
  PresaleStoreRefundsService,
];

@Module({
  imports: [BillingCoreModule],
  providers: [
    PresaleLedgerService,
    PresalePaymentsHandler,
    PresaleRefundService,
    PresaleJobsService,
    ...STORE,
  ],
  exports: [
    PresaleLedgerService,
    PresalePaymentsHandler,
    PresaleRefundService,
    PresaleJobsService,
    ...STORE,
  ],
})
export class PresaleCoreModule {}
