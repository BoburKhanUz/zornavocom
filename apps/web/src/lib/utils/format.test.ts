import { describe, expect, it } from 'vitest';
import { formatCompact, formatDate, formatDuration, formatNumber } from './format';

describe('format', () => {
  it('davomiylik', () => {
    expect(formatDuration(222)).toBe('3:42');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
  it("o'zbekcha raqamlar", () => {
    expect(formatNumber(450000, 'uz-Latn')).toBe('450\u00a0000');
    expect(formatCompact(2_500_000, 'uz-Latn')).toBe('2,5\u00a0mln');
    expect(formatCompact(2_000_000, 'uz-Cyrl')).toBe('2\u00a0млн');
    expect(formatCompact(980_000, 'uz-Latn')).toBe('980\u00a0ming');
    expect(formatCompact(1234, 'uz-Latn')).toBe('1\u00a0234');
  });
  it("o'zbekcha sana (Toshkent vaqti)", () => {
    expect(formatDate('2026-12-11T20:00:00Z', 'uz-Latn')).toBe('2026-yil 12-dekabr');
    expect(formatDate('2026-03-01T00:00:00Z', 'uz-Cyrl')).toBe('2026-йил 1-март');
    expect(
      formatDate('2026-12-11T09:05:00Z', 'uz-Latn', {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
      }),
    ).toBe('11-dekabr, 14:05');
  });
});
