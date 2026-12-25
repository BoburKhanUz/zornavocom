import { describe, expect, it } from 'vitest';
import { safeNextPath, safeUrl } from './safe-url';

describe('safeNextPath (open redirect)', () => {
  it.each([
    ['/', '/'],
    ['/library', '/library'],
    ['/search?q=navo#top', '/search?q=navo#top'],
    ['/album/123', '/album/123'],
  ])("ichki yo'l %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    '/%09/evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/%0a/evil.com',
    '/%0D%0A/evil.com',
    '/%2509/evil.com',
    '//evil.com',
    '/\\evil.com',
    '/%5cevil.com',
    '/%2f%2fevil.com',
    'https://evil.com',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,x',
    'evil.com',
    '/%ZZ',
    '',
    undefined,
    null,
  ])('rad etiladi: %j', (input) => {
    expect(safeNextPath(input as string | undefined, '/')).toBe('/');
  });
});

describe("safeUrl (API URL'lari)", () => {
  it("http(s) va ichki yo'llar", () => {
    expect(safeUrl('https://cdn.zornavo.com/a.jpg')).toBe('https://cdn.zornavo.com/a.jpg');
    expect(safeUrl('/covers/album-1.svg')).toBe('/covers/album-1.svg');
  });
  it.each([
    'javascript:alert(1)',
    'data:image/png;base64,x',
    '/\\evil.com/a.png',
    '//evil.com/a.png',
    '/%09/evil.com',
  ])('rad: %j', (v) => {
    expect(safeUrl(v)).toBeNull();
  });
});
