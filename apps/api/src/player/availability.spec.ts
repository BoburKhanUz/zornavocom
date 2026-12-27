import { isAvailableIn } from './availability';

describe('isAvailableIn', () => {
  const rule = (
    mode: 'include' | 'exclude',
    territories: string[],
    extra: Partial<{ startsAt: Date; endsAt: Date }> = {},
  ) => ({
    mode,
    territories,
    startsAt: extra.startsAt ?? null,
    endsAt: extra.endsAt ?? null,
  });
  it('qoidasiz — hamma joyda', () => expect(isAvailableIn([], 'UZ')).toBe(true));
  it('include', () => {
    expect(isAvailableIn([rule('include', ['UZ', 'KZ'])], 'UZ')).toBe(true);
    expect(isAvailableIn([rule('include', ['UZ'])], 'RU')).toBe(false);
    expect(isAvailableIn([rule('include', ['UZ'])], null)).toBe(false);
  });
  it('exclude', () => {
    expect(isAvailableIn([rule('exclude', ['RU'])], 'RU')).toBe(false);
    expect(isAvailableIn([rule('exclude', ['RU'])], 'UZ')).toBe(true);
    expect(isAvailableIn([rule('exclude', ['RU'])], null)).toBe(true);
  });
  it('muddat', () => {
    const future = new Date(Date.now() + 86_400_000);
    const past = new Date(Date.now() - 86_400_000);
    expect(isAvailableIn([rule('include', ['UZ'], { startsAt: future })], 'RU')).toBe(true);
    expect(isAvailableIn([rule('include', ['UZ'], { endsAt: past })], 'RU')).toBe(true);
  });
});
