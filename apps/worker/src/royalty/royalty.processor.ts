import { Injectable } from '@nestjs/common';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/** royalty navbati (TODO: sub-agent). */
@Injectable()
export class RoyaltyProcessor implements QueueProcessor {
  handlers(): JobHandlers {
    return {};
  }
}
