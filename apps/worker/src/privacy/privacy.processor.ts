import { Injectable } from '@nestjs/common';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/** privacy navbati (TODO: sub-agent). */
@Injectable()
export class PrivacyProcessor implements QueueProcessor {
  handlers(): JobHandlers {
    return {};
  }
}
