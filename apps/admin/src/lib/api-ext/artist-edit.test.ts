import { describe, expect, it } from 'vitest';
import type { AdminArtistDetail } from '@zornavo/shared';
import { artistPatch, formFromArtist, socialOk, uzPhone } from './artist-edit';

const was = formFromArtist({
  name: 'Rayhon',
  bio: 'Xonanda',
  city: null,
  socials: { instagram: 'https://instagram.com/r' },
} as unknown as AdminArtistDetail);

describe('artistPatch', () => {
  it('o‘zgarmagan forma — bo‘sh so‘rov; faqat o‘zgargani yuboriladi', () => {
    expect(artistPatch(was, structuredClone(was))).toEqual({});
    const now = structuredClone(was);
    now.city = ' Toshkent ';
    now.bio = '';
    now.socials.instagram = '';
    now.socials.telegram = 'https://t.me/r';
    expect(artistPatch(was, now, { avatarUploadId: 'a1' })).toEqual({
      city: 'Toshkent',
      bio: null,
      socials: { telegram: 'https://t.me/r' },
      avatarUploadId: 'a1',
    });
  });
});

it('telefon har xil yozilsa ham bir xil ko‘rinishga keladi', () => {
  for (const v of ['90 123 45 67', '998901234567', '+998 (90) 123-45-67'])
    expect(uzPhone(v)).toBe('+998901234567');
  for (const v of ['', '12345', '+7 900 123 45 67']) expect(uzPhone(v)).toBeNull();
});

it('faqat https havola qabul qilinadi', () => {
  expect(socialOk('')).toBe(true);
  expect(socialOk('https://t.me/r')).toBe(true);
  expect(socialOk('javascript:alert(1)')).toBe(false);
  expect(socialOk('t.me/r')).toBe(false);
});
