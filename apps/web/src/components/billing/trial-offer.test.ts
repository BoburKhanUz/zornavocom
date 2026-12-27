import { describe, expect, it } from 'vitest';
import { trialOfferAvailable } from './paywall-view';

const me = (premium: boolean, trialAvailable: boolean) => ({
  trialAvailable,
  entitlement: { premium },
});

describe('Premium sahifasi — "N kun bepul" sinov belgisi', () => {
  it('mehmonga koʻrsatiladi', () => expect(trialOfferAvailable('guest', undefined)).toBe(true));
  it('Premium foydalanuvchiga koʻrsatilmaydi (server trialAvailable: true desa ham)', () =>
    expect(trialOfferAvailable('authenticated', me(true, true))).toBe(false));
  it('trialAvailable: false — koʻrsatilmaydi', () =>
    expect(trialOfferAvailable('authenticated', me(false, false))).toBe(false));
  it('/billing/me hali yuklanmagan yoki xato — koʻrsatilmaydi (miltillamasin)', () =>
    expect(trialOfferAvailable('authenticated', undefined)).toBe(false));
  it('bepul, sinov mavjud — koʻrsatiladi', () =>
    expect(trialOfferAvailable('authenticated', me(false, true))).toBe(true));
});
