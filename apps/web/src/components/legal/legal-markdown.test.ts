import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { headingId, LegalMarkdown, safeHref } from './legal-markdown';

const render = (source: string) => renderToStaticMarkup(createElement(LegalMarkdown, { source }));
/** Server renderi natijasini DOM sifatida tekshirish (DOMParser skriptlarni bajarmaydi). */
const dom = (source: string) =>
  new DOMParser().parseFromString(`<body>${render(source)}</body>`, 'text/html').body;

describe('LegalMarkdown — xavfsiz render', () => {
  it('xom HTML (script, iframe, img onerror, style) DOM ga tushmaydi', () => {
    const md = [
      '# Sarlavha',
      '',
      'Matn <script>alert(1)</script> davomi.',
      '',
      '<script>window.__pwned = 1</script>',
      '',
      '<img src=x onerror="alert(1)">',
      '',
      '<iframe src="https://evil.example"></iframe>',
      '',
      '<div style="position:fixed">qopqon</div>',
      '',
      '<a href="javascript:alert(1)">bos</a>',
    ].join('\n');
    const el = dom(md);
    expect(el.querySelector('script, iframe, img, div[style], style')).toBeNull();
    expect(el.querySelectorAll('[onerror], [onclick], [style]')).toHaveLength(0);
    const html = render(md);
    expect(html).not.toMatch(/<script|<iframe|<img|onerror|javascript:/i);
    expect(el.textContent).toContain('Matn');
  });

  it('xavfli havola protokollari (javascript:, data:, vbscript:) — havola emas, oddiy matn', () => {
    const el = dom(
      '[a](javascript:alert(1)) [b](data:text/html;base64,PHNjcmlwdD4=) [c](vbscript:x) [d](//evil.example/x)',
    );
    expect(el.querySelectorAll('a')).toHaveLength(0);
    expect(el.textContent).toContain('a');
    expect(el.textContent).toContain('d');
  });

  it("rasm Markdown sintaksisi — rasm emas (kuzatuv pikseli yo'q)", () => {
    const el = dom('![pixel](https://tracker.example/p.gif) matn');
    expect(el.querySelector('img')).toBeNull();
  });

  it("ruxsat etilgan tuzilma: sarlavhalar bir pog'ona past (h1 yo'q), jadval, ro'yxat, iqtibos, havolalar", () => {
    const el = dom(
      [
        '# Hujjat',
        '## 1. Umumiy',
        '> **NAMUNA**',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '- bir',
        '- ikki',
        '',
        '[Maxfiylik](/privacy) · [lex.uz](https://lex.uz/docs/1) · [pochta](mailto:legal@zornavo.com)',
      ].join('\n'),
    );
    expect(el.querySelector('h1')).toBeNull();
    expect(el.querySelector('h2')?.textContent).toBe('Hujjat');
    expect(el.querySelector('h3')?.id).toBe('1-umumiy');
    expect(el.querySelector('table td')?.textContent).toBe('1');
    expect(el.querySelectorAll('ul li')).toHaveLength(2);
    expect(el.querySelector('blockquote strong')?.textContent).toBe('NAMUNA');
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/privacy',
      'https://lex.uz/docs/1',
      'mailto:legal@zornavo.com',
    ]);
    const ext = links[1]!;
    expect(ext.getAttribute('target')).toBe('_blank');
    expect(ext.getAttribute('rel')).toContain('noopener');
    expect(links[0]!.getAttribute('target')).toBeNull();
  });

  it('safeHref va headingId', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref(' JAVASCRIPT:alert(1)')).toBeNull();
    expect(safeHref('http://insecure.example')).toBeNull();
    expect(safeHref('/terms')).toEqual({ kind: 'internal', href: '/terms' });
    expect(safeHref('#x')).toEqual({ kind: 'anchor', href: '#x' });
    expect(headingId('2. Ёш чекловлари')).toBe('2-ёш-чекловлари');
  });
});

describe('formatLegalDate', () => {
  it("o'zbek tillari — ICU ga bog'liq emas; ru/en — Intl", async () => {
    const { formatLegalDate } = await import('@/lib/legal');
    expect(formatLegalDate('2027-01-22T20:00:00Z', 'uz-Latn')).toBe('23-yanvar, 2027'); // Toshkent vaqti (UTC+5)
    expect(formatLegalDate('2027-01-22T20:00:00Z', 'uz-Cyrl')).toBe('23-январ, 2027');
    expect(formatLegalDate('2027-01-23T00:00:00Z', 'en')).toContain('2027');
    expect(formatLegalDate('2027-01-23T00:00:00Z', 'ru')).toBe('23 января 2027');
  });
});

describe("LegalMarkdown — bo'sh jadval sarlavhasi", () => {
  it("`| | |` sarlavhasi chiqarilmaydi, ma'lumot qatorlari qoladi", () => {
    const el = dom('| | |\n| --- | --- |\n| Kompaniya | X |');
    expect(el.querySelector('thead')).toBeNull();
    expect(el.querySelector('td')?.textContent).toBe('Kompaniya');
  });
});
