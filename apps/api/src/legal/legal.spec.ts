import {
  localeFromHeader,
  pickLocalizedText,
  seoDescription,
  transliterateMarkdown,
} from './legal-text';
import { pickVersions, versionsToRetire, type VersionLike } from './legal-versions';

const DAY = 86_400_000;
const now = new Date('2027-01-01T00:00:00Z');
const v = (
  id: string,
  version: number,
  status: VersionLike['status'],
  effOffsetDays: number | null,
  published = true,
): VersionLike => ({
  id,
  version,
  status,
  publishedAt: published ? new Date(now.getTime() - 40 * DAY) : null,
  effectiveAt: effOffsetDays === null ? null : new Date(now.getTime() + effOffsetDays * DAY),
});

describe('legal versiyalar', () => {
  it('joriy — kuchga kirgan eng katta; kutilayotgan — kelajakdagi published', () => {
    const r = pickVersions(
      [v('a', 1, 'published', -30), v('b', 2, 'published', 20), v('c', 3, 'draft', null, false)],
      now,
    );
    expect(r.current?.id).toBe('a');
    expect(r.upcoming?.id).toBe('b');
    expect(
      pickVersions([v('a', 1, 'published', -30), v('b', 2, 'published', -1)], now).current?.id,
    ).toBe('b');
    expect(pickVersions([v('a', 1, 'retired', -30)], now).current).toBeNull();
    // effectiveAt yo'q — publishedAt ishlatiladi
    expect(pickVersions([v('a', 1, 'published', null)], now).current?.id).toBe('a');
  });

  it('retire: kelajakdagi versiya — kuchdagisi qoladi, boshqa kutilayotganlar almashtiriladi; darhol — hammasi', () => {
    const list = [
      v('a', 1, 'published', -30),
      v('b', 2, 'published', 20),
      v('n', 3, 'draft', null, false),
    ];
    expect(versionsToRetire(list, 'n', new Date(now.getTime() + 30 * DAY), now)).toEqual(['b']);
    expect(versionsToRetire(list, 'n', now, now).sort()).toEqual(['a', 'b']);
  });
});

describe('legal matn', () => {
  it('uz-Cyrl transliteratsiya: Markdown tuzilmasi, havola, kod, URL, brend saqlanadi', () => {
    const md =
      '# ZoʻrNavo — Foydalanish shartlari\n\n[Maxfiylik siyosati](/privacy), `terms_of_use`, https://lex.uz/docs/1, support@zornavo.com, oʻz, MChJ';
    const out = transliterateMarkdown(md);
    expect(out).toContain('# ZoʻrNavo — Фойдаланиш шартлари');
    expect(transliterateMarkdown("ZoʻrNavo'ga xush kelibsiz, ZoʻrNavoning")).toBe(
      "ZoʻrNavo'га хуш келибсиз, ZoʻrNavoнинг",
    );
    expect(out).toContain('[Махфийлик сиёсати](/privacy)');
    expect(out).toContain('`terms_of_use`');
    expect(out).toContain('https://lex.uz/docs/1');
    expect(out).toContain('support@zornavo.com');
    expect(out).toContain('ўз');
    expect(out).toContain('МЧЖ');
  });

  it('til zaxiralari', () => {
    const texts = [
      { locale: 'uz-Latn', body: 'Salom' },
      { locale: 'ru', body: 'Привет' },
    ];
    expect(pickLocalizedText(texts, 'ru')).toMatchObject({ locale: 'ru', fallback: 'none' });
    expect(pickLocalizedText(texts, 'uz-Cyrl')).toMatchObject({
      locale: 'uz-Cyrl',
      fallback: 'transliterated',
      body: 'Салом',
    });
    expect(pickLocalizedText(texts, 'en')).toMatchObject({
      locale: 'ru',
      fallback: 'other_locale',
    });
    expect(pickLocalizedText([{ locale: 'ru', body: 'Привет' }], 'uz-Latn')).toMatchObject({
      locale: 'ru',
      fallback: 'other_locale',
    });
    expect(pickLocalizedText([{ locale: 'uz-Latn', body: '  ' }], 'uz-Latn')).toBeNull();
    expect(localeFromHeader('ru-RU,ru;q=0.9')).toBe('ru');
    expect(localeFromHeader('uz-Cyrl')).toBe('uz-Cyrl');
    expect(localeFromHeader(undefined)).toBe('uz-Latn');
  });

  it("SEO tavsifi: iqtibos/sarlavha/jadval o'tkaziladi, Markdown belgilarisiz, ≤ 160", () => {
    const d = seoDescription(
      "> **NAMUNA**\n\n# Sarlavha\n\n| a | b |\n\nMatnda “**ZoʻrNavo**” deganda [kompaniya](/x) tushuniladi va bu yetarlicha uzun jumla bo'lishi kerak. ".padEnd(
        400,
        'x',
      ),
    );
    expect(d).toMatch(/^Matnda “ZoʻrNavo” deganda kompaniya/);
    expect(d!.length).toBeLessThanOrEqual(160);
  });
});
