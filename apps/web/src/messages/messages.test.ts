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

const placeholders = (s: string) => (s.match(/\{(\w+)/g) ?? []).sort();

describe('tarjimalar', () => {
  const base = keys(uzLatn);
  const get = (o: object, path: string) =>
    path.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown>)[k], o) as string;
  for (const [name, msgs] of Object.entries({ 'uz-Cyrl': uzCyrl, ru, en })) {
    it(`${name}: barcha kalitlar mavjud`, () => {
      expect(keys(msgs).sort()).toEqual([...base].sort());
    });
    it(`${name}: o'zgaruvchilar bir xil`, () => {
      for (const k of base)
        expect(placeholders(get(msgs, k)), k).toEqual(placeholders(get(uzLatn, k)));
    });
  }
  it('kirill tarjimada lotin harflari qolmagan (brend va atamalardan tashqari)', () => {
    const allowed =
      /\b(ZoʻrNavo|Zornavo|AI|Google Play|Google|Apple|Telegram|Email|email|Premium|Lossless|FLAC|EP|SMS|Enter|E|XX|plural|other|terms|privacy|Family|Push|push|2FA|ID|IP|iPhone|Android|GarageBand|App|Store|YouTube|Mac|Finder|Windows|Devices|iTunes|Download|m4r)\b/g;
    for (const k of keys(uzCyrl)) {
      let v = get(uzCyrl, k).replace(/<\/?\w+>/g, '');
      // ICU: {count, plural, other {# та …}} — faqat o'zgaruvchi nomlari va kalit so'zlarni olib tashlaymiz
      v = v.replace(/\{\s*\w+\s*(,\s*\w+\s*,?)?/g, '').replace(allowed, '');
      expect(/[A-Za-z]/.test(v), `${k}: ${v}`).toBe(false);
    }
  });
});

describe('uz-Latn: oʻ/gʻ belgisi bir xil (U+02BB)', () => {
  it("o' / g' / o‘ o'rniga oʻ / gʻ — ilova bo'ylab bir xil tipografiya", async () => {
    const billing = (await import('../components/billing/messages/uz-Latn.json')).default;
    const account = (await import('../components/account/messages/uz-Latn.json')).default;
    const bad: string[] = [];
    for (const [name, cat] of Object.entries({ app: uzLatn, billing, account }))
      for (const k of keys(cat)) {
        const v = k
          .split('.')
          .reduce<unknown>((acc, p) => (acc as Record<string, unknown>)[p], cat) as string;
        if (/[oOgG][‘’'](?=[a-zA-Z])/.test(v.replace(/ZoʻrNavo’/g, '')))
          bad.push(`${name}:${k}: ${v}`);
      }
    expect(bad).toEqual([]);
  });
});

describe('tarjimalar (umumiy tekshiruv: @zornavo/shared compareCatalogs)', () => {
  it("kalitlar bir xil, bo'sh qiymat yo'q, ICU parametrlari mos, kirillda lotin qolmagan", () => {
    const issues = compareCatalogs(
      uzLatn,
      { 'uz-Cyrl': uzCyrl, ru, en },
      {
        allowLatin: [
          'Lossless',
          'EP',
          'Enter',
          'XX',
          'terms',
          'privacy',
          '2FA',
          'Push',
          'iPhone',
          'Android',
          'GarageBand',
          'App Store',
          'YouTube',
          'Mac',
          'Finder',
          'Windows',
          'Devices',
          'iTunes',
          'Download',
          'm4r',
        ],
      },
    );
    expect(issues, formatCatalogIssues(issues)).toEqual([]);
  });
});
