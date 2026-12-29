import { describe, expect, it } from 'vitest';
import { clock, parseClock } from './media-time';
import { advertiserErrors, toAdvertiserInput, type AdvertiserForm } from './advertiser-form';
import { CREATIVE_ACCEPT, creativeFileError } from './creative-file';
import { BANNER_TARGET, bannerImageError, bannerTarget } from './banner-form';
import { videoStatusAction } from './api-ext/gaps';
import { flattenPayload } from './application-payload';
import { approvalEnrolment } from './settings-map';

describe('media-time', () => {
  it('m:ss va butun soniyalarni millisekundga aylantiradi', () => {
    expect(parseClock('1:05')).toBe(65_000);
    expect(parseClock(' 0:00 ')).toBe(0);
    expect(parseClock('42')).toBe(42_000);
    expect(parseClock('1:60')).toBeNull();
    expect(parseClock('abc')).toBeNull();
    expect(parseClock('-1')).toBeNull();
    expect(clock(65_000)).toBe('1:05');
    expect(clock(parseClock('12:34')!)).toBe('12:34');
  });
});

describe('advertiser-form', () => {
  const base: AdvertiserForm = {
    name: 'Uzum Market',
    legalName: '',
    taxId: '',
    contactEmail: '',
    contactPhone: '',
    status: 'active',
  };
  it("bo'sh ixtiyoriy maydonlarni null qiladi va probellarni kesadi", () => {
    expect(toAdvertiserInput({ ...base, name: '  Uzum  ', legalName: ' ' })).toEqual({
      name: 'Uzum',
      legalName: null,
      taxId: null,
      contactEmail: null,
      contactPhone: null,
      status: 'active',
    });
  });
  it('umumiy Zod sxemasi bilan tekshiradi', () => {
    expect(advertiserErrors(base)).toEqual({});
    expect(advertiserErrors({ ...base, name: '' }).name).toBe(true);
    expect(advertiserErrors({ ...base, contactEmail: 'not-an-email' }).contactEmail).toBe(true);
  });
});

describe('creative-file', () => {
  it('formatga mos MIME va hajmni tekshiradi', () => {
    expect(creativeFileError('banner', { type: 'image/png', size: 1000 })).toBeNull();
    expect(creativeFileError('banner', { type: 'video/mp4', size: 1000 })).toBe('wrongType');
    expect(creativeFileError('audio', { type: 'audio/mpeg', size: 300 * 1024 * 1024 })).toBe(
      'tooLarge',
    );
    expect(creativeFileError('video', { type: 'video/mp4', size: 0 })).toBe('tooLarge');
    expect(CREATIVE_ACCEPT.player_cover).toBe('image/jpeg,image/png,image/webp');
  });
});

describe('banner-form', () => {
  it('ichki deep-link yoki https havolani qabul qiladi', () => {
    expect(BANNER_TARGET.test('zornavo://playlist/0193a3c4-1111-7222-8333-444455556666')).toBe(
      true,
    );
    expect(BANNER_TARGET.test('https://zornavo.com/promo')).toBe(true);
    expect(BANNER_TARGET.test('http://example.com')).toBe(false);
    expect(bannerTarget('zornavo://Album/0193A3C4-1111-7222-8333-444455556666')).toEqual({
      targetType: 'album',
      targetId: '0193a3c4-1111-7222-8333-444455556666',
    });
    expect(bannerTarget('https://zornavo.com')).toBeNull();
    expect(BANNER_TARGET.test('zornavo://user/0193a3c4-1111-7222-8333-444455556666')).toBe(false);
    expect(BANNER_TARGET.test('javascript:alert(1)')).toBe(false);
  });
  it('rasm turi va hajmini tekshiradi', () => {
    expect(bannerImageError({ type: 'image/webp', size: 5 })).toBeNull();
    expect(bannerImageError({ type: 'image/gif', size: 5 })).toBe('imageType');
    expect(bannerImageError({ type: 'image/png', size: 21 * 1024 * 1024 })).toBe('imageSize');
  });
});

describe('flattenPayload', () => {
  it("ichma-ich obyektni tekis ro'yxatga aylantiradi, bo'sh qiymat va kind'ni tashlaydi", () => {
    expect(
      flattenPayload({
        kind: 'artist',
        fullName: 'Asal',
        bank: { account: '2021', mfo: '', inn: null },
        genres: ['pop', 'rap'],
      }),
    ).toEqual([
      ['fullName', 'Asal'],
      ['bank.account', '2021'],
      ['genres', 'pop, rap'],
    ]);
  });
});

describe('approvalEnrolment', () => {
  it('tasdiq natijasidan bir martalik kodni oladi', () => {
    expect(
      approvalEnrolment({
        result: { enrolment: { token: 'tok', expiresAt: '2026-12-24T00:00:00Z' } },
      }),
    ).toEqual({ token: 'tok', expiresAt: '2026-12-24T00:00:00Z' });
    expect(approvalEnrolment({ result: { ok: true } })).toBeNull();
    expect(approvalEnrolment({})).toBeNull();
    expect(approvalEnrolment({ result: { enrolment: { token: 5, expiresAt: 'x' } } })).toBeNull();
  });
});

describe('video holati tugmalari', () => {
  it("navbatdagi klipni yashirish mumkin, moderatsiyadagisini nashr qilib bo'lmaydi", () => {
    expect(videoStatusAction('published')).toBe('hide');
    expect(videoStatusAction('scheduled')).toBe('hide');
    expect(videoStatusAction('draft')).toBe('publish');
    expect(videoStatusAction('taken_down')).toBe('publish');
    expect(videoStatusAction('in_review')).toBeNull();
    expect(videoStatusAction('rejected')).toBeNull();
  });
});
