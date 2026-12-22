import { formatLegalDate } from '@/features/legal/format';

describe('formatLegalDate', () => {
  it('Toshkent vaqti va o\'zbek oylari', () => {
    expect(formatLegalDate('2027-01-22T20:00:00Z', 'uz-Latn')).toBe('23-yanvar, 2027');
    expect(formatLegalDate('2027-01-22T20:00:00Z', 'uz-Cyrl')).toBe('23-январ, 2027');
    expect(formatLegalDate('2027-01-22T20:00:00Z', 'ru')).toBe('23.01.2027');
    expect(formatLegalDate('bad', 'en')).toBe('bad');
  });
});
