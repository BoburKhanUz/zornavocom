import {
  FREE_FOR_ALL_FEATURES,
  PLAN_COMPARISON_ROWS,
  PREMIUM_UPSELL_BENEFITS,
  PREMIUM_UPSELL_REASONS,
  type PlanCell,
} from '@zornavo/shared';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import ru from '@/messages/ru.json';
import uzCyrl from '@/messages/uz-Cyrl.json';
import uzLatn from '@/messages/uz-Latn.json';
import { useFreeTier } from '@/stores/free-tier';

const CELL_KINDS: PlanCell['kind'][] = [
  'yes',
  'no',
  'unlimited',
  'perHour',
  'kbps',
  'lossless',
  'shuffleOnly',
  'basic',
  'withAds',
  'noAds',
];

describe('bepul tarif: tarjimalar', () => {
  it.each([
    ['uz-Latn', uzLatn],
    ['uz-Cyrl', uzCyrl],
    ['ru', ru],
    ['en', en],
  ])('%s: jadval qatorlari, kataklar, upsell sabablari va afzalliklar', (_l, m) => {
    const ft = m.freeTier;
    for (const r of PLAN_COMPARISON_ROWS) expect(ft.compare.rows[r]).toBeTruthy();
    for (const c of CELL_KINDS) expect(ft.compare.cell[c]).toBeTruthy();
    for (const f of FREE_FOR_ALL_FEATURES) expect(ft.compare.freeForAll[f]).toBeTruthy();
    for (const r of PREMIUM_UPSELL_REASONS) {
      expect(ft.upsell.reasons[r].title).toBeTruthy();
      expect(ft.upsell.reasons[r].text).toBeTruthy();
    }
    for (const b of PREMIUM_UPSELL_BENEFITS) expect(ft.upsell.benefits[b]).toBeTruthy();
    expect(ft.trial.banner).toContain('{days}');
    expect(ft.compare.cell.perHour).toContain('{count}');
    expect(m.notifications.billing.welcome_trial_ending.body).toContain('{days}');
  });
});

describe('free-tier store', () => {
  it('upsell: sabab bilan ochiladi va yopiladi', () => {
    useFreeTier.getState().openUpsell('repeat');
    expect(useFreeTier.getState().upsell).toEqual({ reason: 'repeat' });
    useFreeTier.getState().openUpsell({ reason: 'skip', retryAt: 123, limit: 6 });
    expect(useFreeTier.getState().upsell).toMatchObject({ reason: 'skip', limit: 6 });
    useFreeTier.getState().closeUpsell();
    expect(useFreeTier.getState().upsell).toBeNull();
  });
});
