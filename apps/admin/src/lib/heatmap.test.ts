import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  HEAT_CARD_BG,
  HEAT_PAGE_BG,
  heatCell,
  NON_TEXT_MIN,
  TEXT_MIN,
} from './heatmap';

const values = Array.from({ length: 101 }, (_, i) => i / 100);

describe('retensiya issiqlik xaritasi kontrasti (WCAG)', () => {
  it('kontrast formulasi: oq/qora = 21:1, brend oltin #09090b ustida ~12:1', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(contrastRatio('#facc15', '#09090b')).toBeGreaterThan(12);
  });

  it('har bir qiymat (0–100%) katagi #09090b va karta foni bilan >= 3:1 (past qiymatlar ham)', () => {
    for (const v of values) {
      const { backgroundColor } = heatCell(v);
      expect(contrastRatio(backgroundColor, HEAT_PAGE_BG), `v=${v}`).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
      expect(contrastRatio(backgroundColor, HEAT_CARD_BG), `v=${v}`).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('katakdagi foiz matni har bir qiymatda >= 4.5:1', () => {
    for (const v of values) {
      const { backgroundColor, color } = heatCell(v);
      expect(
        contrastRatio(backgroundColor, color),
        `v=${v} ${backgroundColor}/${color}`,
      ).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });

  it('shkala oltin rangda va monoton: qiymat oshsa katak ochmaydi (yorqinlik kamaymaydi)', () => {
    const hexes = values.map((v) => heatCell(v).backgroundColor);
    for (const h of hexes) {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
      expect(r!).toBeGreaterThan(b!); // sariq/oltin tus (ko'k kanal past)
      expect(g!).toBeGreaterThan(b!);
    }
    for (let i = 1; i < hexes.length; i++)
      expect(contrastRatio(hexes[i]!, '#000000')).toBeGreaterThanOrEqual(
        contrastRatio(hexes[i - 1]!, '#000000') - 1e-9,
      );
    expect(heatCell(0).backgroundColor).not.toBe(heatCell(1).backgroundColor);
  });

  it('chegaradan tashqari / NaN qiymat xavfsiz', () => {
    expect(heatCell(-1)).toEqual(heatCell(0));
    expect(heatCell(2)).toEqual(heatCell(1));
    expect(heatCell(Number.NaN)).toEqual(heatCell(0));
  });
});
