import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { RoyaltyCalculationService } from '../../../api/src/royalty/royalty-calculation.service';
import type { RoyaltyCalculateInput, RoyaltyEngine } from './royalty-engine';

/**
 * `ROYALTY_ENGINE` ning API servisi bilan bog'lanishi (W5: `apps/api/src/royalty`). Hisob mantiqi faqat API'da —
 * worker `RoyaltyCalculationService.createRun()` + `execute()` ni chaqiradi (ikkalasi ham idempotent/qulflangan).
 * `rerun=false` va davrda yakunlangan run bo'lsa — yangisi yaratilmaydi, oxirgisi qaytariladi.
 */
@Injectable()
export class ApiRoyaltyEngine implements RoyaltyEngine {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calc: RoyaltyCalculationService,
  ) {}

  async calculate(input: RoyaltyCalculateInput): Promise<{ runId: string; status: string }> {
    if (!input.rerun) {
      const done = await this.prisma.royaltyCalculationRun.findFirst({
        where: { periodId: input.periodId, status: 'completed' },
        orderBy: { runNumber: 'desc' },
        select: { id: true, status: true },
      });
      if (done) return { runId: done.id, status: done.status };
    }
    const run = await this.calc.createRun(input.periodId, input.requestedById ?? null);
    const out = await this.calc.execute(run.id);
    return { runId: out.id, status: out.status };
  }

  async executeRun(runId: string): Promise<{ runId: string; status: string }> {
    const out = await this.calc.execute(runId);
    return { runId: out.id, status: out.status };
  }
}
