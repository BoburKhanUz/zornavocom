import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

/** Lokal fayllar to'g'ri UTF-8 (yarim ko'p baytli belgi — ekranda "�" bo'lib chiqadi). */
function localeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return localeFiles(p);
    return /(uz-Latn|uz-Cyrl|ru|en)\.ts$/.test(n) ? [p] : [];
  });
}

describe('locale files encoding', () => {
  const root = path.join(__dirname, '..');
  const files = ['i18n', 'billing', 'oqim', 'social', 'presale'].flatMap((d) =>
    localeFiles(path.join(root, d)),
  );

  it('finds the locale files', () => {
    expect(files.length).toBeGreaterThanOrEqual(16);
  });

  it.each(files.map((f) => [path.relative(root, f), f]))('%s is valid UTF-8', (_name, file) => {
    const bytes = readFileSync(file);
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow();
  });

  it('uz-Latn brend qo‘shimchasi ’ (U+2019) bilan yoziladi', () => {
    for (const f of files.filter((x) => x.endsWith('uz-Latn.ts'))) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/ZoʻrNavo[ʻʼ'][a-z]/);
    }
  });
});
