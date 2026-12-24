import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module';
import { PresaleJobsService } from './presale-jobs.service';
import { PresaleLedgerService } from './presale-ledger.service';
import { PresalePaymentsHandler } from './presale-payments.handler';
import { PresaleRefundService } from './presale-refund.service';

/**
 * Presale yadrosi (controller'larsiz): API ham, worker (`presale` navbati) ham import qiladi.
 * `PresalePaymentsHandler` billing'ga `payments.purpose = presale` ishlovchisi sifatida ro'yxatdan o'tadi — provayder
 * callback'i qaysi jarayonda kelmasin (API webhook yoki worker kuzatuvi), xarid bir xil ochiladi.
 * Global bog'liqliklar: Prisma, Settings, Audit, Notifications, QueueProducer.
 */
@Module({
  imports: [BillingCoreModule],
  providers: [PresaleLedgerService, PresalePaymentsHandler, PresaleRefundService, PresaleJobsService],
  exports: [PresaleLedgerService, PresalePaymentsHandler, PresaleRefundService, PresaleJobsService],
})
export class PresaleCoreModule {}
