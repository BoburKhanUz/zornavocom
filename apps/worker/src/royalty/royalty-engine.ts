/**
 * Royalti hisoblash dvigateli — INTEGRATSIYA NUQTASI.
 *
 * Hisob mantiqi API'da (W5: `apps/api/src/royalty`, pro-rata — docs/DB.md §3, qoidalar `royalty-rules.ts`).
 * Worker uni qayta yozmaydi: `worker.module.ts` da token `ApiRoyaltyEngine` (`api-royalty-engine.ts`) ga bog'langan —
 * u API `RoyaltyCalculationService.createRun()` + `execute()` ni chaqiradi.
 *
 * Kontrakt: `calculate` bitta davr uchun yangi `royalty_calculation_runs` qatorini yaratadi (yoki `rerun=false`
 * bo'lsa va muvaffaqiyatli run bo'lsa — mavjudini qaytaradi), natijada `{ runId, status }`. Idempotent bo'lishi shart
 * (vazifa qayta urinilishi mumkin). Davr holati (open → calculating → calculated) dvigatel ichida boshqariladi.
 */
export interface RoyaltyCalculateInput {
  periodId: string;
  periodStart: string;
  periodEnd: string;
  rerun: boolean;
  requestedById?: string;
}

export interface RoyaltyEngine {
  calculate(input: RoyaltyCalculateInput): Promise<{ runId: string; status: string }>;
  /** Admin panelda yaratilgan (`running`) run'ni bajarish — idempotent (`running` bo'lmasa o'zgarishsiz qaytadi). */
  executeRun(runId: string): Promise<{ runId: string; status: string }>;
}

export const ROYALTY_ENGINE = Symbol('ROYALTY_ENGINE');

/** Dvigatel hali ulanmagan: vazifa qaytarib bo'lmaydigan xato bilan tugaydi (dead-letter + alert) — jim o'tkazilmaydi. */
export class RoyaltyEngineNotIntegrated implements RoyaltyEngine {
  async calculate(): Promise<{ runId: string; status: string }> {
    throw new RoyaltyEngineMissingError();
  }

  async executeRun(): Promise<{ runId: string; status: string }> {
    throw new RoyaltyEngineMissingError();
  }
}

export class RoyaltyEngineMissingError extends Error {
  constructor() {
    super(
      "royalti dvigateli ulanmagan (apps/api/src/royalty servisini ROYALTY_ENGINE ga bog'lang)",
    );
    this.name = 'RoyaltyEngineMissingError';
  }
}
