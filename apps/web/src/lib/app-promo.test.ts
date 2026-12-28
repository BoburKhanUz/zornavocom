import { APP_PROMO_DEFAULT, clientPublicSettingsSchema, isAppStoreUrl } from '@zornavo/shared';
import { describe, expect, it } from 'vitest';
import { promoView, storeUrlFor } from './app-promo';

const ios = 'https://apps.apple.com/uz/app/zornavo/id1234567890';
const android = 'https://play.google.com/store/apps/details?id=com.zornavo.app';
const promo = { ...APP_PROMO_DEFAULT, iosUrl: ios, androidUrl: android };
const base = {
  promo,
  os: 'android' as const,
  standalone: false,
  snoozedUntil: 0,
  now: 1000,
  plays: 0,
  playing: false,
  pathname: '/',
};

describe('promoView', () => {
  it('oddiy holatda chiziq, yetarlicha tinglangach oyna — hech qachon ikkalasi', () => {
    expect(promoView(base)).toBe('strip');
    expect(promoView({ ...base, plays: 3 })).toBe('sheet');
  });
  it('musiqa ijro etilayotganda va klip/Premium sahifasida oyna chiqmaydi', () => {
    expect(promoView({ ...base, plays: 9, playing: true })).toBe('strip');
    expect(promoView({ ...base, plays: 9, pathname: '/video/x' })).toBe('strip');
    expect(promoView({ ...base, plays: 9, pathname: '/premium' })).toBe('strip');
  });
  it("har biri alohida o'chiriladi", () => {
    expect(promoView({ ...base, plays: 9, promo: { ...promo, sheet: false } })).toBe('strip');
    expect(promoView({ ...base, promo: { ...promo, strip: false } })).toBe('none');
    expect(promoView({ ...base, plays: 9, promo: { ...promo, strip: false } })).toBe('sheet');
    expect(promoView({ ...base, plays: 9, promo: { ...promo, strip: false, sheet: false } })).toBe(
      'none',
    );
  });
  it("kompyuter, o'rnatilgan PWA, yopilgan muddat va havolasiz platformada — hech narsa", () => {
    expect(promoView({ ...base, os: null })).toBe('none');
    expect(promoView({ ...base, standalone: true })).toBe('none');
    expect(promoView({ ...base, snoozedUntil: 1001 })).toBe('none');
    expect(promoView({ ...base, snoozedUntil: 1000 })).toBe('strip');
    expect(promoView({ ...base, promo: { ...promo, androidUrl: '' } })).toBe('none');
  });
  it("har platforma o'z do'koniga", () => {
    expect(storeUrlFor(promo, 'ios')).toBe(ios);
    expect(storeUrlFor(promo, 'android')).toBe(android);
  });
});

describe("do'kon havolasi", () => {
  it('faqat rasmiy ilova sahifasi', () => {
    expect(isAppStoreUrl('ios', ios)).toBe(true);
    expect(isAppStoreUrl('android', android)).toBe(true);
    for (const bad of [
      'javascript:alert(1)',
      'http://apps.apple.com/app/id1',
      'https://apps.apple.com.evil.example/app/id1',
      'https://u:p@apps.apple.com/app/id1',
      android,
    ])
      expect(isAppStoreUrl('ios', bad), bad).toBe(false);
    expect(isAppStoreUrl('android', 'https://play.google.com/store/apps/details')).toBe(false);
  });
  it('eski server yoki buzilgan qiymat — standart (taklif chiqmaydi)', () => {
    expect(clientPublicSettingsSchema.parse({}).app_promo).toEqual(APP_PROMO_DEFAULT);
    expect(clientPublicSettingsSchema.parse({ app_promo: 5 }).app_promo).toEqual(APP_PROMO_DEFAULT);
  });
});
