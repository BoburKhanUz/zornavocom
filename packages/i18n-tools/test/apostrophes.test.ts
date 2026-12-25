import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fixSource,
  hasWrongUzApostrophe,
  normalizeUzApostrophes,
  scanApostrophes,
  scanSource,
} from '../src/apostrophes';

const ROOT = resolve(__dirname, '../../..');
/** uz-Latn lugʻatlari (va ichida `uz`/`uz-Latn` boʻlimi bor modullar) shu kataloglarda. */
const DIRS = [
  'apps/web/src',
  'apps/studio/src',
  'apps/admin/src',
  'apps/mobile/src',
  'packages/shared/src',
  'packages/panel-ui/src',
  'apps/api/src',
  'apps/worker/src',
];

describe('oʻzbek apostroflari (ʻ U+02BB / ʼ U+02BC)', () => {
  it('oʻ/gʻ → ʻ, tutuq → ʼ, chet soʻz + qoʻshimcha → ʼ', () => {
    expect(normalizeUzApostrophes("so'm to'lash, qo'llab-quvvatladi")).toBe(
      'soʻm toʻlash, qoʻllab-quvvatladi',
    );
    expect(normalizeUzApostrophes("Oila a'zolari, san'atkor, ma'lumot")).toBe(
      'Oila aʼzolari, sanʼatkor, maʼlumot',
    );
    expect(normalizeUzApostrophes("O'z, G'alaba, tog'")).toBe('Oʻz, Gʻalaba, togʻ');
    expect(normalizeUzApostrophes("Studio'ga, ZoʻrNavo’da, Premium’ni, API'da")).toBe(
      'Studioʼga, ZoʻrNavo’da, Premiumʼni, APIʼda',
    );
    expect(normalizeUzApostrophes("ZoʻrNavo'ga, ZoʻrNavoʼning")).toBe('ZoʻrNavo’ga, ZoʻrNavo’ning');
    expect(hasWrongUzApostrophe('ZoʻrNavo’ning')).toBe(false);
    expect(hasWrongUzApostrophe('ZoʻrNavoʼning')).toBe(true);
    expect(normalizeUzApostrophes('so‘m, san‘at')).toBe('soʻm, sanʼat');
  });

  it('soʻz chegarasidagi tirnoqlar va ICU qoʻshtirnoqlari tegilmaydi', () => {
    expect(normalizeUzApostrophes("'Salom' dedi")).toBe("'Salom' dedi");
    expect(normalizeUzApostrophes('{count} ta')).toBe('{count} ta');
  });

  it('skaner faqat uz boʻlimlarini tekshiradi va tuzatadi', () => {
    const src = `export const fooUz = { a: "so'm", b: 'to\\'lov' };\nexport const fooRu = { a: "it's" };\nconst T = { 'uz-Latn': "O'z", en: "Don't" };\n`;
    const found = scanSource('x.ts', src);
    expect(found.map((f) => f.text)).toEqual(["so'm", "to'lov", "O'z"]);
    const fixed = fixSource(src, found);
    expect(fixed).toContain('a: "soʻm"');
    expect(fixed).toContain("b: 'toʻlov'");
    expect(fixed).toContain(`'uz-Latn': "Oʻz"`);
    expect(fixed).toContain(`{ a: "it's" }`);
    expect(fixed).toContain(`en: "Don't"`);
    expect(
      scanSource('messages/uz-Latn.json', '{ "k": "Ma\'lumot", "o\'k": "x" }').map((f) => f.text),
    ).toEqual(["Ma'lumot"]);
  });

  it('web, studio, admin, mobil va paketlardagi uz-Latn lugʻatlarida ASCII/tipografik apostrof yoʻq', () => {
    const findings = scanApostrophes(ROOT, DIRS);
    const report = findings
      .map(
        (f) =>
          `${f.file}:${f.line} ${JSON.stringify(f.text)} → ${JSON.stringify(normalizeUzApostrophes(f.text))}`,
      )
      .join('\n');
    expect(findings, `Soʻz ichida ʻ (oʻ/gʻ) yoki ʼ (tutuq) ishlating:\n${report}`).toEqual([]);
  });
});
