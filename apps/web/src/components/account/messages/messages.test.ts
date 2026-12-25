import { describe, expect, it } from 'vitest';
import { compareCatalogs, formatCatalogIssues } from '@zornavo/shared';
import en from './en.json';
import ru from './ru.json';
import uzCyrl from './uz-Cyrl.json';
import uzLatn from './uz-Latn.json';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? keys(v as object, `${p}${k}.`) : [`${p}${k}`],
  );
const get = (o: object, path: string) =>
  path.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown>)[k], o) as string;
const vars = (s: string) =>
  [...new Set((s.match(/\{(\w+)[,}]/g) ?? []).map((m) => m.slice(1, -1)))].sort();

describe('akkaunt tarjimalari', () => {
  const base = keys(uzLatn).sort();
  for (const [name, msgs] of Object.entries({ 'uz-Cyrl': uzCyrl, ru, en })) {
    it(`${name}: kalitlar bir xil`, () => expect(keys(msgs).sort()).toEqual(base));
    it(`${name}: o'zgaruvchilar bir xil`, () => {
      for (const k of base) expect(vars(get(msgs, k)), k).toEqual(vars(get(uzLatn, k)));
    });
  }
  it('kirillchada lotin harflari qolmagan (brendlardan tashqari)', () => {
    const allowed =
      /\b(ZoʻrNavo|Zornavo|Premium|JPG|PNG|WebP|PDF|ZIP|MB|mb|count|days|date|name|number|title)\b/g;
    for (const k of keys(uzCyrl))
      expect(get(uzCyrl, k).replace(allowed, ''), k).not.toMatch(/[A-Za-z]/);
  });
});

describe('akkaunt tarjimalari (umumiy tekshiruv: @zornavo/shared compareCatalogs)', () => {
  it("bo'sh qiymat, ortiqcha kalit va ICU parametrlari", () => {
    const issues = compareCatalogs(
      uzLatn,
      { 'uz-Cyrl': uzCyrl, ru, en },
      { allowLatin: ['JPG', 'PNG', 'WebP', 'PDF', 'ZIP', 'MB'] },
    );
    expect(issues, formatCatalogIssues(issues)).toEqual([]);
  });
});
