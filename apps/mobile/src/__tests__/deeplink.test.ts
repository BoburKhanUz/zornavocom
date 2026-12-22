import { validateDeepLink } from '@/lib/deeplink';

const ID = 'a3000000-0000-4000-8000-000000000001';

describe('validateDeepLink', () => {
  it.each([
    [`https://zornavo.com/track/${ID}`, `/track/${ID}`],
    [`https://www.zornavo.com/album/${ID}?utm_source=tg`, `/album/${ID}`],
    [`zornavo://artist/${ID}`, `/artist/${ID}`],
    ['zornavo://search', '/search'],
    ['/playlist/liked', '/playlist/liked'],
    ['https://zornavo.com/', '/'],
    [`/TRACK/${ID.toUpperCase()}/`, `/track/${ID}`],
  ])('accepts %s', (input, expected) => {
    expect(validateDeepLink(input)).toBe(expected);
  });

  it.each([
    `https://evil.com/track/${ID}`,
    `https://zornavo.com.evil.com/track/${ID}`,
    `http://zornavo.com/track/${ID}`,
    `https://user:pass@zornavo.com/track/${ID}`,
    `https://zornavo.com:8443/track/${ID}`,
    'https://zornavo.com/admin',
    '/track/not-a-uuid',
    '/track/../admin',
    '//evil.com/track',
    'javascript:alert(1)',
    'intent://scan/#Intent;scheme=zornavo;end',
    `zornavo://track/${ID}/extra`,
    '',
  ])('rejects %s', (input) => {
    expect(validateDeepLink(input)).toBeNull();
  });
});
