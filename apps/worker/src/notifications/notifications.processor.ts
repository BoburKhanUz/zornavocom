import { Injectable } from '@nestjs/common';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/** notifications navbati (TODO: sub-agent). */
@Injectable()
export class NotificationsProcessor implements QueueProcessor {
  handlers(): JobHandlers {
    return {};
  }
}
