import { describe, expect, it } from 'vitest';
import { uzsToMinor } from './money';

describe('uzsToMinor', () => {
  it("so'mni tiyinga aylantiradi", () => {
    expect(uzsToMinor('1500')).toBe('150000');
    expect(uzsToMinor('1 234 567,5')).toBe('123456750');
    expect(uzsToMinor('0.05')).toBe('5');
    expect(uzsToMinor('0')).toBe('0');
    expect(uzsToMinor('9999999999999999.99')).toBe('999999999999999999');
  });
  it("noto'g'ri qiymatlar — null", () => {
    for (const v of ['', '-5', '1.234', 'abc', '1e5', '12.3.4']) expect(uzsToMinor(v)).toBeNull();
  });
});
