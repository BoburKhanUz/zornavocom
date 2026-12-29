import { describe, expect, it } from 'vitest';
import { applyCoArtists } from './release-form';

const a = { id: 'a', name: 'A' };
const b = { id: 'b', name: 'B' };
const c = { id: 'c', name: 'C' };

describe('applyCoArtists', () => {
  it('qoʻshilgan sanʼatkor qoʻshiqqa bir marta tushadi, qoʻshiqning oʻz tanlovi saqlanadi', () => {
    expect(applyCoArtists([c], [], [a])).toEqual([c, a]);
    expect(applyCoArtists([a], [], [a])).toEqual([a]);
  });
  it('olib tashlangani ketadi, qoʻshiqda qoʻlda olib tashlangani qaytib kelmaydi', () => {
    expect(applyCoArtists([a, c], [a], [])).toEqual([c]);
    expect(applyCoArtists([], [a], [a, b])).toEqual([b]);
  });
});
