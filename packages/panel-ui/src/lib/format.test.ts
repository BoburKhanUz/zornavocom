import { describe, expect, it } from 'vitest';
import { formatCompact, formatDate, formatNumber } from './format';

describe('format', () => {
  it("o'zbekcha raqamlar", () => {
    expect(formatNumber(1234567, 'uz-Latn').replace(/\s/g, ' ')).toBe('1 234 567');
    expect(formatCompact(145300, 'uz-Latn').replace(/\s/g, ' ')).toBe('145,3 ming');
    expect(formatCompact(2_500_000, 'uz-Cyrl').replace(/\s/g, ' ')).toBe('2,5 млн');
  });
  it("o'zbekcha sana", () => {
    expect(formatDate('2026-12-05', 'uz-Latn')).toBe('5-dek, 2026');
    expect(formatDate('2026-03-01', 'uz-Cyrl', { day: 'numeric', month: 'short' })).toBe('1-мар');
  });
});
