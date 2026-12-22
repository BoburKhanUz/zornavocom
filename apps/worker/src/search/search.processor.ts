import { Injectable } from '@nestjs/common';
import type { JobHandlers, QueueProcessor } from '../common/job-runner';

/** search-index navbati (TODO: sub-agent). */
@Injectable()
export class SearchProcessor implements QueueProcessor {
  handlers(): JobHandlers {
    return {};
  }
}
