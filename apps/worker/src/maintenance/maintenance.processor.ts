import { Injectable } from '@nestjs/common';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/** maintenance navbati (TODO: sub-agent). */
@Injectable()
export class MaintenanceProcessor implements QueueProcessor {
  handlers(): JobHandlers {
    return {};
  }
}
