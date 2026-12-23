import { describe, expect, it } from 'vitest';
import { iconButtonTitle } from './button';

describe('iconButtonTitle', () => {
  it('faqat ikonkali tugmada aria-label tooltip bo\'ladi', () => {
    expect(iconButtonTitle('icon', 'O\'chirish', undefined)).toBe('O\'chirish');
    expect(iconButtonTitle('icon-sm', 'Tahrirlash', undefined)).toBe('Tahrirlash');
    expect(iconButtonTitle('md', 'Saqlash', undefined)).toBeUndefined();
  });
  it('aniq berilgan title ustun', () => {
    expect(iconButtonTitle('icon', 'A', 'B')).toBe('B');
  });
});
