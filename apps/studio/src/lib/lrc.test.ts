import { describe, expect, it } from 'vitest';
import { activeLineIndex, exportLrc, formatLrcTime, parseLrc } from './lrc';

describe('LRC', () => {
  it('vaqt formati', () => {
    expect(formatLrcTime(0)).toBe('00:00.00');
    expect(formatLrcTime(65.437)).toBe('01:05.44');
    expect(formatLrcTime(600)).toBe('10:00.00');
  });
  it("eksport: metama'lumot, vaqtsiz qatorlar tashlanadi", () => {
    const out = exportLrc(
      [
        { time: 1.5, text: 'Birinchi qator' },
        { time: null, text: 'vaqtsiz' },
        { time: 12.25, text: '  Ikkinchi\tqator ' },
      ],
      { title: 'Bahor', artist: 'Nurafshon' },
    );
    expect(out).toBe(
      '[ti:Bahor]\n[ar:Nurafshon]\n[00:01.50]Birinchi qator\n[00:12.25]Ikkinchi qator\n',
    );
  });
  it('import: bir nechta teg, offset, millisekund, tartiblash', () => {
    const p = parseLrc(
      '\ufeff[ti:Test]\n[offset:500]\n[00:10.00][00:30.5]Naqarot\n[00:05.123]Boshlanish\nmatn tegsiz\n',
    );
    expect(p.meta.title).toBe('Test');
    expect(p.invalid).toBe(1);
    expect(p.lines).toEqual([
      { time: 4.623, text: 'Boshlanish' },
      { time: 9.5, text: 'Naqarot' },
      { time: 30, text: 'Naqarot' },
    ]);
  });
  it('aylanma: eksport -> import', () => {
    const lines = [
      { time: 0.4, text: 'a' },
      { time: 61.07, text: 'b' },
    ];
    expect(parseLrc(exportLrc(lines)).lines).toEqual(lines);
  });
  it('faol qator', () => {
    const lines = [
      { time: 1, text: 'a' },
      { time: 5, text: 'b' },
      { time: null, text: 'c' },
    ];
    expect(activeLineIndex(lines, 0.5)).toBe(-1);
    expect(activeLineIndex(lines, 5.2)).toBe(1);
  });
});
