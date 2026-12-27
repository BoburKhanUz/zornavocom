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

describe('validateDeepLink — open redirect sinfi (boshqaruv belgilari, backslash, kodlash)', () => {
  it.each([
    '/%09/evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/%0a/evil.com',
    '/%250a/evil.com',
    '/\\evil.com',
    '/%5cevil.com',
    '//evil.com',
    '/%2F%2Fevil.com',
    'https://evil.com',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'zornavo://%09evil.com',
    `zornavo://track/${ID}%0a`,
    `https://zornavo.com/track/${ID}%09`,
  ])('rejects %j', (input) => {
    expect(validateDeepLink(input)).toBeNull();
  });
});

describe("validateDeepLink — premium (to'lov qaytishi, taklif)", () => {
  const PAY = 'b1000000-0000-4000-8000-00000000abcd';
  const TOKEN = 'Inv1te_Token-ABCdef12';
  it.each([
    ['https://zornavo.com/premium', '/premium'],
    [`https://zornavo.com/premium/return?paymentId=${PAY}`, `/premium/return?paymentId=${PAY}`],
    [`zornavo://premium/return?paymentId=${PAY}&utm=x`, `/premium/return?paymentId=${PAY}`],
    [`zornavo://premium/invite?token=${TOKEN}`, `/premium/invite?token=${TOKEN}`],
    [`/premium/subscription?token=${TOKEN}`, `/premium/subscription?token=${TOKEN}`],
    ['/premium/return?paymentId=not-a-uuid', '/premium/return'],
    ['/premium/invite?token=short', '/premium/invite'],
    [`/premium/invite?token=${TOKEN}&token=${TOKEN}`, '/premium/invite'],
    [`/premium/invite?token=${TOKEN}%3Cscript%3E`, '/premium/invite'],
    [`/track/${ID}?paymentId=${PAY}`, `/track/${ID}`],
  ])('accepts %s → %s', (input, expected) => {
    expect(validateDeepLink(input)).toBe(expected);
  });

  it.each([
    '/premium/admin',
    '/premium/return/extra',
    'https://evil.com/premium/return',
    '/premiumx',
  ])('rejects %s', (input) => {
    expect(validateDeepLink(input)).toBeNull();
  });
});

describe('validateDeepLink — ijtimoiy marshrutlar (profil, kayfiyat, ulashish tokeni, qisqa havola)', () => {
  const TOKEN = 'AbCdEf_GhIjKl-MnOpQr12';
  it.each([
    [`https://zornavo.com/user/${ID}`, `/user/${ID}`],
    [`zornavo://mood/${ID}`, `/mood/${ID}`],
    ['https://zornavo.com/discover-weekly', '/discover-weekly'],
    // token va kod registrga sezgir — kichik harfga o'tkazilmaydi
    [`https://zornavo.com/playlist/shared/${TOKEN}`, `/playlist/shared/${TOKEN}`],
    [`zornavo://playlist/shared/${TOKEN}/`, `/playlist/shared/${TOKEN}`],
    ['https://www.zornavo.com/s/AbC123x?utm=tg', '/s/AbC123x'],
    ['/S/AbC123x', '/s/AbC123x'],
    [`https://zornavo.com/track/${ID}?comments=1`, `/track/${ID}?comments=1`],
    // W35: `@username` profili (registrsiz) va klip
    ['https://zornavo.com/u/Aziza.Music', '/u/aziza.music'],
    ['zornavo://u/bobur_uz/', '/u/bobur_uz'],
    ['https://www.zornavo.com/u/abc', '/u/abc'],
    [`https://zornavo.com/video/${ID}`, `/video/${ID}`],
    [`/track/${ID}?comments=yes`, `/track/${ID}`],
  ])('accepts %s → %s', (input, expected) => {
    expect(validateDeepLink(input)).toBe(expected);
  });

  it.each([
    '/user/not-a-uuid',
    '/u/ab',
    `/u/${'a'.repeat(31)}`,
    '/u/aziza!',
    '/u/%D0%B0%D0%B7%D0%B8%D0%B7%D0%B0',
    '/u/aziza/extra',
    '/video/not-a-uuid',
    '/playlist/shared/short',
    '/playlist/shared/has%20space-aaaaaaaaaaaa',
    '/playlist/shared/<script>aaaaaaaaaaaa',
    '/s/ab',
    '/s/abc/extra',
    'https://evil.com/s/AbC123x',
    '/s/..%2Fadmin',
  ])('rejects %s', (input) => {
    expect(validateDeepLink(input)).toBeNull();
  });
});
