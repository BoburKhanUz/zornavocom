import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('qochirish va formula himoyasi', () => {
    expect(toCsv([['a,b', 'x"y', '=SUM(A1)', -5, '-12.5', '@cmd']])).toBe(
      '"a,b","x""y",\'=SUM(A1),-5,-12.5,\'@cmd',
    );
  });
});
