import type { PremiumUpsellReason } from '@zornavo/shared';
import { create } from 'zustand';

export interface UpsellRequest {
  reason: PremiumUpsellReason;
  /** Skip limiti: keyingi skip qachon mumkin (epoch ms) va soatlik limit. */
  retryAt?: number | null;
  limit?: number | null;
}

interface FreeTierState {
  /** `GET /player/entitlements` → `shuffleOnly` (bepul tarif, `free_shuffle_only`). Mehmon/yuklanmagan — false. */
  shuffleOnly: boolean;
  /** Faol xush kelibsiz sinov tugash vaqti (ISO) yoki null. */
  trialEndsAt: string | null;
  /** Soatlik skip limiti (`skipLimitPerHour`; Premium/mehmon — null). Navbat oxiridagi mahalliy skip hisobi uchun. */
  skipLimitPerHour: number | null;
  upsell: UpsellRequest | null;
  setEntitlements(e: {
    shuffleOnly: boolean;
    trialEndsAt: string | null;
    skipLimitPerHour?: number | null;
  }): void;
  /** Yagona Premium upsell oynasini ochish (PremiumGate) — har bir cheklov shu orqali. */
  openUpsell(req: UpsellRequest | PremiumUpsellReason): void;
  closeUpsell(): void;
}

export const useFreeTier = create<FreeTierState>()((set) => ({
  shuffleOnly: false,
  trialEndsAt: null,
  skipLimitPerHour: null,
  upsell: null,
  setEntitlements: (e) =>
    set({
      shuffleOnly: e.shuffleOnly,
      trialEndsAt: e.trialEndsAt,
      skipLimitPerHour: e.skipLimitPerHour ?? null,
    }),
  openUpsell: (req) => set({ upsell: typeof req === 'string' ? { reason: req } : req }),
  closeUpsell: () => set({ upsell: null }),
}));

export const openPremiumUpsell = (req: UpsellRequest | PremiumUpsellReason) =>
  useFreeTier.getState().openUpsell(req);
