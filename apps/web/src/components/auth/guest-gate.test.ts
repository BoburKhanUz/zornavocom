import { describe, expect, it } from 'vitest';
import { guestGateState } from './guest-gate';

describe('guestGateState — "faqat akkaunt bilan" (web)', () => {
  it('rejim ochiq yoki sozlama hali kelmagan — doim ochiq', () => {
    expect(
      guestGateState({ guestAccessWeb: true, status: 'anonymous', pathname: '/artist/1' }),
    ).toBe('open');
    expect(guestGateState({ guestAccessWeb: undefined, status: 'anonymous', pathname: '/' })).toBe(
      'open',
    );
  });

  it('yopiq: mehmon → redirect; sessiya tekshirilmoqda → checking; kirgan → open', () => {
    expect(
      guestGateState({ guestAccessWeb: false, status: 'anonymous', pathname: '/presale/9' }),
    ).toBe('redirect');
    expect(guestGateState({ guestAccessWeb: false, status: 'unknown', pathname: '/search' })).toBe(
      'checking',
    );
    expect(
      guestGateState({ guestAccessWeb: false, status: 'authenticated', pathname: '/search' }),
    ).toBe('open');
  });

  it('yopiq: huquqiy va kirish sahifalari mehmonga ham ochiq', () => {
    for (const p of [
      '/terms',
      '/privacy',
      '/cookies',
      '/copyright',
      '/community-guidelines',
      '/advertising-policy',
      '/how-recommendations-work',
      '/login',
      '/reset-password',
    ])
      expect(guestGateState({ guestAccessWeb: false, status: 'anonymous', pathname: p })).toBe(
        'open',
      );
  });
});
