import { randomDigits, safeEqual } from './crypto.util';
import { maskEmail, maskPhone } from './mask.util';

describe('crypto util', () => {
  it('randomDigits har doim 6 xonali raqam', () => {
    for (let i = 0; i < 500; i++) expect(randomDigits(6)).toMatch(/^\d{6}$/);
  });

  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });

  it('maskalash', () => {
    expect(maskPhone('+998901234567')).toBe('+99890***4567');
    expect(maskEmail('user@example.com')).toBe('u***@example.com');
  });
});
