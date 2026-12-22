import { describe, expect, it } from 'vitest';
import { AUTH_COOKIES, AUTH_HEADERS, AUTH_TRANSPORT_COOKIE } from '@zornavo/shared';
import { ACCESS_COOKIE, CSRF_COOKIE, CSRF_HEADER, REFRESH_COOKIE, TRANSPORT_COOKIE, TRANSPORT_HEADER, safeNextPath } from './security';

describe('auth kelishuvi (@zornavo/shared bilan bir xil)', () => {
  it('cookie va sarlavha nomlari shared konstantalaridan', () => {
    expect(ACCESS_COOKIE).toBe(AUTH_COOKIES.access);
    expect(REFRESH_COOKIE).toBe(AUTH_COOKIES.refresh);
    expect(CSRF_COOKIE).toBe(AUTH_COOKIES.csrf);
    expect(CSRF_HEADER).toBe(AUTH_HEADERS.csrf);
    expect(TRANSPORT_HEADER).toBe(AUTH_HEADERS.transport);
    expect(TRANSPORT_COOKIE).toBe(AUTH_TRANSPORT_COOKIE);
  });

  it('eski zn_* nomlari ishlatilmaydi', () => {
    for (const v of [ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE]) expect(v.startsWith('zn_')).toBe(false);
  });
});

describe('safeNextPath (open redirect)', () => {
  it.each([
    ['/releases', '/releases'],
    ['/releases?tab=draft#top', '/releases?tab=draft#top'],
    ['/a/../b', '/b'],
    ['/search?q=%D0%B0', '/search?q=%D0%B0'],
  ])('ichki yo\'l %s -> %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    '/%09/evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/\r/evil.com',
    '/%0a/evil.com',
    '/%0d%0a/evil.com',
    '/%2509/evil.com',
    '//evil.com',
    '///evil.com',
    '/\\evil.com',
    '/%5cevil.com',
    '/%5Cevil.com',
    '/%2F/evil.com',
    '/%2f%2fevil.com',
    'https://evil.com',
    'http:evil.com',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    ' /evil',
    'evil.com',
    '/\u0000/evil.com',
    '/%E0%A4%A',
    '',
    null,
    undefined,
  ])('rad etiladi: %j', (input) => {
    expect(safeNextPath(input as string | null | undefined, '/fallback')).toBe('/fallback');
  });

  it('haqiqiy origin bilan ham faqat yo\'l qaytaradi', () => {
    expect(safeNextPath('/x?y=1', '/', 'https://leybl.zornavo.com')).toBe('/x?y=1');
    expect(safeNextPath('//leybl.zornavo.com.evil.com/', '/', 'https://leybl.zornavo.com')).toBe('/');
  });
});
