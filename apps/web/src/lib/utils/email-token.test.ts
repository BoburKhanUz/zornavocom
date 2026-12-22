import { describe, expect, it } from 'vitest';
import { tokenFromHash } from './email-token';

describe('tokenFromHash (SEC2-N07)', () => {
  const tok = 'A'.repeat(43);
  it('fragmentdagi tokenni o\'qiydi', () => {
    expect(tokenFromHash(`#token=${tok}`)).toBe(tok);
    expect(tokenFromHash(`token=${tok}&x=1`)).toBe(tok);
  });
  it('yo\'q yoki noto\'g\'ri format — bo\'sh', () => {
    expect(tokenFromHash('')).toBe('');
    expect(tokenFromHash('#token=short')).toBe('');
    expect(tokenFromHash(`#token=${tok}%3Cscript%3E`)).toBe('');
  });
});
