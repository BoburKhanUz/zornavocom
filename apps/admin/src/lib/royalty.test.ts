import { describe, expect, it } from 'vitest';
import { ROYALTY_PERIOD_STATUSES } from '@zornavo/shared';
import { ROYALTY_UI_STAGES, royaltyStatusLabel, royaltyUiStage } from './royalty';

describe('royalty UI stages', () => {
  it('derives awaiting_approval from a calculated period with a pending request', () => {
    expect(royaltyUiStage('calculated', false)).toBe('calculated');
    expect(royaltyUiStage('calculated', true)).toBe('awaiting_approval');
  });
  it('maps every DB status to a known stage', () => {
    for (const s of ROYALTY_PERIOD_STATUSES)
      expect(ROYALTY_UI_STAGES).toContain(royaltyUiStage(s, false));
    expect(royaltyUiStage('calculating', false)).toBe('open');
    expect(royaltyStatusLabel('calculating', false)).toBe('calculating');
    expect(royaltyStatusLabel('closed', false)).toBe('closed');
  });
});
