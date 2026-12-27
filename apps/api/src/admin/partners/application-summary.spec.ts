import { normalizeApplicationSummary } from './application-summary';

describe('normalizeApplicationSummary', () => {
  it('studio artist arizasi: stageName, city, socials', () => {
    expect(
      normalizeApplicationSummary({
        stageName: 'Acc Sado',
        country: 'UZ',
        city: 'Toshkent',
        socials: { instagram: 'https://instagram.com/sado', telegram: '', youtube: null },
        claimArtistId: null,
      }),
    ).toEqual({
      name: 'Acc Sado',
      genres: [],
      links: ['https://instagram.com/sado'],
      city: 'Toshkent',
    });
  });
  it('studio leybl arizasi: companyName, website', () => {
    expect(
      normalizeApplicationSummary({
        companyName: 'Acc Records',
        website: 'https://acc.uz',
        contactName: 'X',
      }),
    ).toMatchObject({ name: 'Acc Records', links: ['https://acc.uz'], city: null });
  });
  it('umumiy shakl (displayName) ustun', () => {
    expect(
      normalizeApplicationSummary({
        displayName: 'Ali V',
        stageName: 'boshqa',
        genres: ['pop'],
        links: ['https://a.uz'],
      }),
    ).toEqual({ name: 'Ali V', genres: ['pop'], links: ['https://a.uz'], city: null });
  });
  it("bo'sh / noto'g'ri qiymat", () => {
    expect(normalizeApplicationSummary(null)).toEqual({
      name: null,
      genres: [],
      links: [],
      city: null,
    });
    expect(normalizeApplicationSummary({ stageName: '   ' }).name).toBeNull();
  });
});
