import { gradientFromColor, pickI18n } from './common/catalog-read.service';
import { cacheControlValue, etagMatches, weakEtag } from './common/http-cache';
import { localeFromAcceptLanguage } from './common/viewer';
import { parseLrc } from './lyrics/lyrics.service';

describe('kashfiyot yordamchilari', () => {
  it('parseLrc: teglar tashlanadi, bir nechta vaqt belgisi, tartiblash, kasr qismi', () => {
    expect(parseLrc('[ar:X]\n[00:05.00]B\n[00:01.5]A\n[01:00.123][00:02]C\nmatnsiz qator')).toEqual(
      [
        { timeMs: 1500, text: 'A' },
        { timeMs: 2000, text: 'C' },
        { timeMs: 5000, text: 'B' },
        { timeMs: 60123, text: 'C' },
      ],
    );
    expect(parseLrc('')).toEqual([]);
  });

  it('ETag va Cache-Control', () => {
    const e = weakEtag('{"a":1}');
    expect(e).toMatch(/^W\/"[\w-]{27}"$/);
    expect(weakEtag('{"a":1}')).toBe(e);
    expect(weakEtag('{"a":2}')).not.toBe(e);
    expect(etagMatches(e, e)).toBe(true);
    expect(etagMatches(`"x", ${e.slice(2)}`, e)).toBe(true);
    expect(etagMatches('*', e)).toBe(true);
    expect(etagMatches(undefined, e)).toBe(false);
    expect(etagMatches('W/"other"', e)).toBe(false);
    expect(
      cacheControlValue({
        maxAge: 60,
        sMaxAge: 300,
        staleWhileRevalidate: 600,
        personalised: false,
      }),
    ).toBe('public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    expect(cacheControlValue({ maxAge: 600, sMaxAge: 600, personalised: true })).toBe(
      'private, max-age=60, must-revalidate',
    );
  });

  it("Accept-Language → qo'llab-quvvatlanadigan til", () => {
    expect(localeFromAcceptLanguage('ru-RU,ru;q=0.9,en;q=0.8')).toBe('ru');
    expect(localeFromAcceptLanguage('de;q=1, en;q=0.5, uz;q=0.7')).toBe('uz-Latn');
    expect(localeFromAcceptLanguage('uz-Cyrl-UZ')).toBe('uz-Cyrl');
    expect(localeFromAcceptLanguage('fr, de')).toBeNull();
    expect(localeFromAcceptLanguage(undefined)).toBeNull();
  });

  it('gradient va i18n tanlovi', () => {
    expect(gradientFromColor('#ff0000,#00ff00')).toEqual(['#ff0000', '#00ff00']);
    expect(gradientFromColor('linear-gradient(90deg, #111 0%, #222 100%)')).toEqual([
      '#111',
      '#222',
    ]);
    expect(gradientFromColor('#abc')).toEqual(['#abc', '#09090b']);
    expect(gradientFromColor(null)).toEqual(['#facc15', '#09090b']);
    expect(pickI18n({ 'uz-Latn': 'Salom', ru: 'Привет' }, 'ru', 'x')).toBe('Привет');
    expect(pickI18n({ 'uz-Latn': 'Salom', ru: ' ' }, 'ru', 'x')).toBe('Salom');
    expect(pickI18n({ en: 'Hi' }, 'uz-Cyrl', 'x')).toBe('Hi');
    expect(pickI18n(null, 'en', 'x')).toBe('x');
  });
});
