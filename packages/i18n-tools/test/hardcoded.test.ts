import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatFindings, hasVisibleLetters, scanDirs, scanSource } from '../src/scan-hardcoded';

const ROOT = resolve(__dirname, '../../..');
/** Tekshiriladigan UI kodlari. design/ shablon va ishlab chiqarishga kirmaydigan kodlar kiritilmagan. */
export const UI_DIRS = [
  'apps/web/src',
  'apps/studio/src',
  'apps/admin/src',
  'apps/mobile/src',
  'packages/panel-ui/src',
];

describe('scanner', () => {
  it('matn, atribut va satr bolalarini topadi', () => {
    const f = scanSource(
      'x.tsx',
      `export const A = () => <div aria-label="Yopish" title={t('x')}><p>Salom dunyo</p>{'Qidirish'}<img alt="" />{t('ok')}<span>ZoʻrNavo · 2FA</span></div>;`,
    );
    expect(f.map((x) => `${x.kind}:${x.text}`)).toEqual([
      'attr:Yopish',
      'text:Salom dunyo',
      'literal:Qidirish',
    ]);
  });
  it('i18n-ignore izohi va brendlar', () => {
    const f = scanSource('x.tsx', `const A = () => (\n  // i18n-ignore\n  <p>Salom</p>\n);`);
    expect(f).toEqual([]);
    expect(hasVisibleLetters('Zornavo Premium')).toBe(false);
    expect(hasVisibleLetters('ZoʻrNavo Premium')).toBe(false);
    expect(hasVisibleLetters('ZoʻrNavo Studio')).toBe(false);
    expect(hasVisibleLetters('—')).toBe(false);
    expect(hasVisibleLetters('UZS · 128 kbps')).toBe(false);
    expect(hasVisibleLetters('Pleylist')).toBe(true);
  });
  it('yorliq jadvallari (*_LABEL, *_NAMES) qiymatlari ham tekshiriladi', () => {
    const f = scanSource(
      'x.ts',
      `const PROVIDER_LABEL: Record<string, string> = { click: 'Click', promo: 'Promo', manual: 'Manual' };\nconst LANG_LABEL = { ru: 'Русский' } as const;`,
    );
    expect(f.map((x) => x.text)).toEqual(['Promo', 'Manual']);
  });
});

describe("UI kodida i18n'siz matn yo'q", () => {
  it.each(UI_DIRS)('%s', (dir) => {
    const findings = scanDirs(ROOT, [dir]);
    expect(
      findings,
      `Qattiq yozilgan matnlar (i18n kalitiga o'tkazing yoki brend bo'lsa ALLOW ga qo'shing):\n${formatFindings(findings)}`,
    ).toEqual([]);
  });
});
