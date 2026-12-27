import { describe, expect, it } from 'vitest';
import { createTranslator, interpolate, latnToCyrl } from './core';

describe('latnToCyrl', () => {
  it('asosiy harflar va digraflar', () => {
    expect(latnToCyrl("O'zbekiston")).toBe('Ўзбекистон');
    expect(latnToCyrl('Shartnoma')).toBe('Шартнома');
    expect(latnToCyrl("yo'q")).toBe('йўқ');
    expect(latnToCyrl("g'oya")).toBe('ғоя');
    expect(latnToCyrl('choy')).toBe('чой');
    expect(latnToCyrl('Yangi reliz')).toBe('Янги релиз');
  });
  it("e harfi: so'z boshida э, undoshdan keyin е", () => {
    expect(latnToCyrl('eng yaxshi')).toBe('энг яхши');
    expect(latnToCyrl('teatr')).toBe('театр');
  });
  it('tutuq belgisi ъ ga aylanadi', () => {
    expect(latnToCyrl("ma'lumot")).toBe('маълумот');
  });
  it("placeholder, qisqartma va brendlar o'zgarmaydi", () => {
    expect(latnToCyrl('{count} ta trek ISRC ZoʻrNavo')).toBe('{count} та трек ISRC ZoʻrNavo');
    expect(latnToCyrl('SMS kod')).toBe('СМС код');
  });
});

describe('translator', () => {
  it("interpolatsiya va zaxira lug'at", () => {
    expect(interpolate('Salom, {name}!', { name: 'Ali' })).toBe('Salom, Ali!');
    const t = createTranslator({ a: { b: 'B {x}' } }, { c: 'C' });
    expect(t('a.b', { x: 1 })).toBe('B 1');
    expect(t('c')).toBe('C');
  });
});

describe('lookup', () => {
  it('nuqtali kalitlarni (ruxsat nomlari) topadi', () => {
    const t = createTranslator({
      perms: { 'catalog.edit': 'Katalogni tahrirlash' },
      a: { b: 'ok' },
    });
    expect(t('perms.catalog.edit')).toBe('Katalogni tahrirlash');
    expect(t('a.b')).toBe('ok');
  });
});

describe('pluralForm / tPlural', () => {
  it('ru: one/few/many, en va oʻzbekcha: one/other', async () => {
    const { pluralForm, tPlural } = await import('./core');
    expect([1, 3, 5, 21].map((n) => pluralForm('ru', n))).toEqual(['one', 'few', 'many', 'one']);
    expect([1, 2].map((n) => pluralForm('en', n))).toEqual(['one', 'other']);
    expect(['one', 'other']).toContain(pluralForm('uz-Cyrl', 5));
    const t = (k: string, v?: Record<string, string | number>) => `${k}:${v?.count}`;
    expect(tPlural(t, 'ru', 'x.n', 5)).toBe('x.n.many:5');
  });
});
