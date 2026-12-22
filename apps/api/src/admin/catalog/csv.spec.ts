import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('qo\'shtirnoq, ichki "" va qator ko\'chishi', () => {
    expect(parseCsv('title,artist\n"Salom, dunyo","A ""B"""\r\nX,Y\n')).toEqual([
      ['title', 'artist'],
      ['Salom, dunyo', 'A "B"'],
      ['X', 'Y'],
    ]);
  });
  it('nuqta-vergul ajratgich va BOM', () => {
    expect(parseCsv('\uFEFFtitle;artist\nA;B')).toEqual([
      ['title', 'artist'],
      ['A', 'B'],
    ]);
  });
  it('ko\'p qatorli maydon', () => {
    expect(parseCsv('a\n"1\n2"')).toEqual([['a'], ['1\n2']]);
  });
});
