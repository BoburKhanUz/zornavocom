import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { stripPhone, uzPhoneField } from './phone';

describe('uzPhoneField', () => {
  const f = uzPhoneField('xato');
  it("xato matnidagi formatni ('+998 XX XXX XX XX') qabul qiladi va normallashtiradi", () => {
    expect(f.parse('+998 93 555 03 03')).toBe('+998935550303');
    expect(f.parse('+998 (93) 555-03-03')).toBe('+998935550303');
    expect(f.parse('+998935550303')).toBe('+998935550303');
  });
  it("noto'g'ri raqamni rad etadi", () => {
    expect(f.safeParse('+998').success).toBe(false);
    expect(f.safeParse('+7 900 123 45 67').success).toBe(false);
    expect(f.safeParse('+998 93 555 03 0').success).toBe(false);
  });
  it("bo'sh qiymatga ruxsat (ixtiyoriy maydon)", () => {
    expect(f.or(z.literal('')).parse('')).toBe('');
    expect(stripPhone(' +998 90 ')).toBe('+99890');
  });
});
