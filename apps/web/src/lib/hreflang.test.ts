import { describe, expect, it } from 'vitest';
import { HREFLANG, alternateLanguages, localizedPath, parseLangParam } from './hreflang';

describe('hreflang manzillari', () => {
  it('parseLangParam: hreflang kodlari va ilova tillari, katta-kichik harf farqsiz', () => {
    expect(parseLangParam('uz')).toBe('uz-Latn');
    expect(parseLangParam('uz-Latn')).toBe('uz-Latn');
    expect(parseLangParam('UZ-CYRL')).toBe('uz-Cyrl');
    expect(parseLangParam('ru')).toBe('ru');
    expect(parseLangParam('en')).toBe('en');
    for (const bad of [null, undefined, '', 'de', 'uz-Arab', 'ru-RU'])
      expect(parseLangParam(bad)).toBeNull();
  });

  it("localizedPath: lang qo'shiladi/almashtiriladi, boshqa parametrlar saqlanadi", () => {
    expect(localizedPath('/track/t1', 'ru')).toBe('/track/t1?lang=ru');
    expect(localizedPath('/', 'uz-Latn')).toBe('/?lang=uz');
    expect(localizedPath('/search?q=a&lang=en', 'uz-Cyrl')).toBe('/search?q=a&lang=uz-Cyrl');
    expect(localizedPath('/search?lang=en', null)).toBe('/search');
  });

  it('alternateLanguages: 4 til + x-default, nisbiy va mutlaq', () => {
    expect(alternateLanguages('/album/a1')).toEqual({
      uz: '/album/a1?lang=uz',
      'uz-Cyrl': '/album/a1?lang=uz-Cyrl',
      ru: '/album/a1?lang=ru',
      en: '/album/a1?lang=en',
      'x-default': '/album/a1',
    });
    const abs = alternateLanguages('/', 'https://zornavo.com/');
    expect(abs['x-default']).toBe('https://zornavo.com');
    expect(abs.uz).toBe('https://zornavo.com/?lang=uz');
    expect(Object.keys(abs)).toHaveLength(5);
  });

  it("har hreflang kodi parseLangParam orqali o'z tiliga qaytadi", () => {
    for (const [locale, code] of Object.entries(HREFLANG))
      expect(parseLangParam(code)).toBe(locale);
  });
});
