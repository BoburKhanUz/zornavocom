import type { RoyaltyPeriodStatus } from '@zornavo/shared';

/**
 * Royalti sahifasidagi bosqichlar (faqat UI). Asos — DB `RoyaltyPeriodStatus`; "tasdiq kutilmoqda" alohida
 * holat emas: hisoblangan davr + ochiq to'rt ko'z (royalties.approve) so'rovi bo'lsa hosil qilinadi.
 */
export const ROYALTY_UI_STAGES = [
  'open',
  'calculated',
  'awaiting_approval',
  'approved',
  'closed',
] as const;
export type RoyaltyUiStage = (typeof ROYALTY_UI_STAGES)[number];

export function royaltyUiStage(
  status: RoyaltyPeriodStatus,
  hasPendingApproval: boolean,
): RoyaltyUiStage {
  switch (status) {
    case 'open':
    case 'calculating':
      return 'open';
    case 'calculated':
      return hasPendingApproval ? 'awaiting_approval' : 'calculated';
    default:
      return status;
  }
}

/** Holat belgisi: hisoblanayotgan davr "calculating" bo'lib ko'rinadi, aks holda UI bosqichi. */
export function royaltyStatusLabel(
  status: RoyaltyPeriodStatus,
  hasPendingApproval: boolean,
): RoyaltyPeriodStatus | RoyaltyUiStage {
  return status === 'calculating' ? status : royaltyUiStage(status, hasPendingApproval);
}
