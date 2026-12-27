import { describe, expect, it } from 'vitest';
import { canonicalShareUrl } from './share-url';

describe('canonicalShareUrl', () => {
  it('obyekt turlari va profil', () => {
    expect(
      canonicalShareUrl('https://zornavo.com/', { type: 'track', id: 'abc', title: 'x' }),
    ).toBe('https://zornavo.com/track/abc');
    expect(canonicalShareUrl('https://zornavo.com', { type: 'user', id: 'u1', title: 'x' })).toBe(
      'https://zornavo.com/user/u1',
    );
  });
  it('yopiq pleylist — havola tokeni bilan (kodlangan)', () => {
    expect(
      canonicalShareUrl('https://zornavo.com', { type: 'playlist', id: 'p', title: 'x' }, 'a/b'),
    ).toBe('https://zornavo.com/playlist/shared/a%2Fb');
  });
});
