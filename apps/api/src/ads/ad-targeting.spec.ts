import { ageOf, matchesTargeting, pickWeighted } from './ad-targeting';

const base = {
  locale: 'uz-Latn',
  city: 'Toshkent',
  region: 'TK',
  country: 'UZ',
  platform: 'android',
  gender: 'male',
  birthDate: new Date('2000-06-15'),
};

describe('ad targeting', () => {
  it('cheklovsiz kampaniya hammaga', () => {
    expect(matchesTargeting(null, base)).toBe(true);
    expect(matchesTargeting({}, base)).toBe(true);
  });
  it('til va shahar (registrsiz)', () => {
    expect(matchesTargeting({ locales: ['uz-latn'], cities: ['toshkent'] }, base)).toBe(true);
    expect(matchesTargeting({ locales: ['ru'] }, base)).toBe(false);
    expect(matchesTargeting({ cities: ['Samarqand'] }, base)).toBe(false);
    expect(matchesTargeting({ cities: ['Toshkent'] }, { ...base, city: null })).toBe(false);
  });
  it('tarif va yosh', () => {
    expect(matchesTargeting({ plans: ['individual'] }, base)).toBe(false);
    expect(matchesTargeting({ ageMin: 18, ageMax: 30 }, base, new Date('2026-12-22'))).toBe(true);
    expect(matchesTargeting({ ageMin: 30 }, base, new Date('2026-12-22'))).toBe(false);
    expect(ageOf(new Date('2000-12-23'), new Date('2026-12-22'))).toBe(25);
  });
  it("ustuvorlik va og'irlik", () => {
    const items = [
      { id: 'a', priority: 1, weight: 1 },
      { id: 'b', priority: 5, weight: 1 },
      { id: 'c', priority: 5, weight: 3 },
    ];
    expect(pickWeighted(items, () => 0)?.id).toBe('b');
    expect(pickWeighted(items, () => 0.99)?.id).toBe('c');
    expect(pickWeighted([], () => 0)).toBeNull();
  });
});
