import { describe, expect, it } from 'vitest';
import { matchScore, rankBy, searchKey, suggestRecent } from './search';
import { cyrillicToLatin, latinToCyrillic, normalizeApostrophes } from './translit';

describe('translit', () => {
  it('kirilldan lotinga', () => {
    expect(cyrillicToLatin('Ёмғир')).toBe('Yomgʻir');
    expect(cyrillicToLatin('Шоҳруҳхон')).toBe('Shohruhxon');
    expect(cyrillicToLatin('Ўзбекистон')).toBe('Oʻzbekiston');
    expect(cyrillicToLatin('Ерлар')).toBe('Yerlar');
  });
  it('lotindan kirillga', () => {
    expect(latinToCyrillic("Yomg'ir")).toBe('Ёмғир');
    expect(latinToCyrillic('Sozlamalar')).toBe('Созламалар');
    expect(latinToCyrillic('Eshitish')).toBe('Эшитиш');
    expect(latinToCyrillic('Qoʻshiq')).toBe('Қўшиқ');
    expect(latinToCyrillic('{count} ta trek', ['trek'])).toBe('{count} та trek');
  });
  it('apostroflar', () => {
    expect(normalizeApostrophes("o'g'il ma'no")).toBe('oʻgʻil maʼno');
  });
});

describe('searchKey', () => {
  it('lotin va kirill bir xil kalit beradi', () => {
    expect(searchKey("Yomg'ir")).toBe(searchKey('ёмғир'));
    expect(searchKey('Yomgʻir')).toBe(searchKey('yomgir'));
    expect(searchKey('Shohruhxon')).toBe(searchKey('ШОҲРУҲХОН'));
  });
  it('x/h farqini yumshatadi (rus klaviaturasi)', () => {
    expect(searchKey('Шохрухон')).toBe(searchKey('Shohruhxon').replace('hh', 'h'));
  });
});

describe('matchScore va rankBy', () => {
  const items = [
    { name: 'Shohruhxon' },
    { name: 'Yulduz Usmonova' },
    { name: 'Sherali Joʻrayev' },
    { name: 'Konsta' },
  ];
  it('prefiks moslik', () => {
    expect(matchScore('shoh', 'Shohruhxon')).toBeGreaterThan(0);
    expect(matchScore('usmon', 'Yulduz Usmonova')).toBeGreaterThan(0);
  });
  it('kirill so‘rov lotin nomni topadi', () => {
    expect(rankBy(items, 'Юлдуз', (i) => [i.name])[0]?.name).toBe('Yulduz Usmonova');
    expect(rankBy(items, 'жўраев', (i) => [i.name])[0]?.name).toBe('Sherali Joʻrayev');
  });
  it('bitta harf xatoga chidamli', () => {
    expect(rankBy(items, 'Konstta', (i) => [i.name])[0]?.name).toBe('Konsta');
    expect(rankBy(items, 'Yuldus', (i) => [i.name])[0]?.name).toBe('Yulduz Usmonova');
  });
  it('mos kelmaydiganini qaytarmaydi', () => {
    expect(rankBy(items, 'zzzz', (i) => [i.name])).toHaveLength(0);
  });
  it('oldingi qidiruvlardan taklif: soʻz boshidan, yozuv farqsiz, aynan oʻzi emas', () => {
    const recent = ['Yulduz Usmonova', 'Malikam', 'Ёмғир', 'yulduzcha', 'yulduzlar', 'mal'];
    expect(suggestRecent('mal', recent)).toEqual(['Malikam']);
    expect(suggestRecent('usm', recent)).toEqual(['Yulduz Usmonova']);
    expect(suggestRecent('yomg', recent)).toEqual(['Ёмғир']);
    expect(suggestRecent('юлдуз', recent)).toEqual(['Yulduz Usmonova', 'yulduzcha', 'yulduzlar']);
    expect(suggestRecent('likam', recent)).toEqual([]);
    expect(suggestRecent("  '", recent)).toEqual([]);
  });
});
