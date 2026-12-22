import { Injectable } from '@nestjs/common';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/** billing navbati (TODO: sub-agent). */
@Injectable()
export class BillingProcessor implements QueueProcessor {
  handlers(): JobHandlers {
    return {};
  }
}
