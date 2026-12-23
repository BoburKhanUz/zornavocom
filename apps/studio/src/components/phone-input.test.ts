import { describe, expect, it } from 'vitest';
import { extractLocalDigits, formatUzPhone } from './phone-input';

describe('extractLocalDigits', () => {
  it("to'liq xalqaro raqam joylashtirilsa 998 prefiksini olib tashlaydi", () => {
    expect(extractLocalDigits('+998 93 555 01 01')).toBe('935550101');
    expect(extractLocalDigits('998935550101')).toBe('935550101');
    expect(extractLocalDigits('+998 (93) 555-01-01')).toBe('935550101');
  });
  it('oddiy kiritishni o‘zgartirmaydi (998 bilan boshlanuvchi 9 xonali mahalliy raqam ham)', () => {
    expect(extractLocalDigits('93 555 01 01')).toBe('935550101');
    expect(extractLocalDigits('998901234')).toBe('998901234');
    expect(extractLocalDigits('9355')).toBe('9355');
  });
  it('formatlash', () => {
    expect(formatUzPhone(extractLocalDigits('+998935550101'))).toBe('93 555 01 01');
  });
});
