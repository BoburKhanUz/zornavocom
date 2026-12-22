/**
 * `royalty` navbati — worker bilan kelishuv (apps/worker). Job: `calculate` { runId }.
 * Worker `RoyaltyCalculationService.execute(runId)` ni chaqiradi (yoki CLI: `node dist/royalty/cli.js execute --run <id>`).
 * `execute` idempotent: run `running` bo'lmasa hech narsa qilmaydi — qayta urinishlar xavfsiz.
 */
export const ROYALTY_QUEUE = 'royalty' as const;
export const ROYALTY_JOB_CALCULATE = 'calculate' as const;
export interface RoyaltyCalculateJob {
  runId: string;
}
