import { Injectable } from '@nestjs/common';
import { JOBS, type BillingJobName } from '@zornavo/shared';
import { BillingJobsService } from '../../../api/src/billing/billing-jobs.service';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/**
 * billing navbati: obunalarni uzaytirish/yopish/eslatmalar (`billing.sweep`), bitta obuna to'lovi, kutilayotgan
 * to'lovlarni bekor qilish, xom payload'larni tozalash, fiskal cheklarni qayta yuborish. Bajaruvchi — API'ning
 * `BillingJobsService.run(name, data)` (to'lov provayderlari, idempotentlik, premium_until — bitta joyda).
 * API ichidagi rejalashtiruvchi (`BILLING_SCHEDULER_ENABLED`) productionda o'chiq — jadval worker'da (scheduler.ts).
 */
@Injectable()
export class BillingProcessor implements QueueProcessor {
  constructor(private readonly billing: BillingJobsService) {}

  private run(name: BillingJobName) {
    return (data: unknown) => this.billing.run(name, data);
  }

  handlers(): JobHandlers {
    return {
      [JOBS.billingSweep]: this.run(JOBS.billingSweep),
      [JOBS.billingCharge]: this.run(JOBS.billingCharge),
      [JOBS.billingExpirePending]: this.run(JOBS.billingExpirePending),
      [JOBS.billingRetention]: this.run(JOBS.billingRetention),
      [JOBS.billingFiscalRetry]: this.run(JOBS.billingFiscalRetry),
    };
  }
}
