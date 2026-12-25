import {
  cyrillicToLatin,
  latinToCyrillic,
  normalizeApostrophes,
  normalizeQuery,
  searchForms,
  stripApostrophes,
} from './transliterate';

describe('transliterate', () => {
  it("kirill → lotin (o'zbek harflari)", () => {
    expect(cyrillicToLatin('Ўзбекистон')).toBe("O'zbekiston");
    expect(cyrillicToLatin('ғалаба')).toBe("g'alaba");
    expect(cyrillicToLatin('Ҳаёт')).toBe('Hayot');
    expect(cyrillicToLatin('қўшиқ')).toBe("qo'shiq");
    expect(cyrillicToLatin('Шаҳзода')).toBe('Shahzoda');
    expect(cyrillicToLatin('Ер')).toBe('Yer');
    expect(cyrillicToLatin('келди')).toBe('keldi');
    expect(cyrillicToLatin('Юлдуз Усмонова')).toBe('Yulduz Usmonova');
  });

  it('lotin → kirill', () => {
    expect(latinToCyrillic("O'zbekiston")).toBe('Ўзбекистон');
    expect(latinToCyrillic('Shahzoda')).toBe('Шаҳзода');
    expect(latinToCyrillic("g'alaba")).toBe('ғалаба');
    expect(latinToCyrillic('Yulduz')).toBe('Юлдуз');
    expect(latinToCyrillic('Ummon')).toBe('Уммон');
    expect(latinToCyrillic('ertak')).toBe('эртак');
    expect(latinToCyrillic("san'at")).toBe('санъат');
  });

  it('apostrof variantlari bir xil', () => {
    for (const v of ['oʻzbek', 'o‘zbek', 'o’zbek', 'oʼzbek', 'o`zbek', "o'zbek"])
      expect(normalizeApostrophes(v)).toBe("o'zbek");
    expect(stripApostrophes("o'zbek")).toBe('ozbek');
  });

  it("normalizeQuery: kirill va lotin so'rovi bir xil kalitga keladi", () => {
    expect(normalizeQuery('  ЎЗБЕК   қўшиқлари ')).toBe("o'zbek qo'shiqlari");
    expect(normalizeQuery('Oʻzbek QOʻSHIQLARI')).toBe("o'zbek qo'shiqlari");
  });

  it('searchForms: lotin, kirill va tutuqsiz shakllar', () => {
    const forms = searchForms('Sevara Nazarxon - Oʻzbegim');
    expect(forms).toEqual(
      expect.arrayContaining([
        "sevara nazarxon - o'zbegim",
        'севара назархон - ўзбегим',
        'sevara nazarxon - ozbegim',
      ]),
    );
    const cyr = searchForms('Шаҳзода');
    expect(cyr).toEqual(expect.arrayContaining(['shahzoda']));
    expect(searchForms('')).toEqual([]);
  });
});
