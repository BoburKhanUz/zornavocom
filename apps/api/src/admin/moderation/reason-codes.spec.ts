import { REJECTION_REASONS } from '@zornavo/shared';
import { MODERATION_REASONS } from '../../../prisma/seed';
import { rejectionText } from '../../studio/releases/studio-releases.service';

describe('moderatsiya sabablari', () => {
  it('seed kodlari admin panel yuboradigan REJECTION_REASONS bilan bir xil', () => {
    expect(MODERATION_REASONS.map(([code]) => code).sort()).toEqual([...REJECTION_REASONS].sort());
    for (const [, label] of MODERATION_REASONS)
      expect(Object.keys(label).sort()).toEqual(['en', 'ru', 'uz-Cyrl', 'uz-Latn']);
  });
  it('studio rad etish matni: sabab nomi (label_i18n) + izoh', () => {
    expect(
      rejectionText({
        note: 'Qayta mastering qiling',
        reason: { labelI18n: { 'uz-Latn': 'Audio sifati past' } },
      }),
    ).toBe('Audio sifati past: Qayta mastering qiling');
    expect(rejectionText({ note: null, reason: { labelI18n: { 'uz-Latn': 'Spam' } } })).toBe(
      'Spam',
    );
    expect(rejectionText({ note: 'Faqat izoh', reason: null })).toBe('Faqat izoh');
    expect(rejectionText(undefined)).toBe('Rad etildi');
  });
});
