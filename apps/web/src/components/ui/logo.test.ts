import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { brand } from '@zornavo/brand';
import { zornavoMark } from '@zornavo/brand/logo-mark';
import { Logo, Wordmark } from './logo';

describe('Wordmark', () => {
  it('odatda role=img + brand.name, ʻ oltin', () => {
    const html = renderToStaticMarkup(createElement(Wordmark, { height: 14 }));
    expect(html).toContain('role="img"');
    expect(html).toContain(`aria-label="${brand.name}"`);
    expect(html).toContain('fill="#FACC15"');
  });

  it('decorative — ekran o‘quvchidan yashirin (nom havoladan)', () => {
    const html = renderToStaticMarkup(createElement(Wordmark, { height: 14, decorative: true }));
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain('aria-label');
  });

  it('Logo — belgi + yozuv', () => {
    const html = renderToStaticMarkup(createElement(Logo));
    expect(html).toContain('src="/brand/logo-mark.svg"');
    expect(html.match(/<svg/g)).toHaveLength(1);
  });

  it('statik belgi — tasdiqlangan brend faylining aynan nusxasi', () => {
    const root = join(__dirname, '../../..');
    const file = readFileSync(join(root, 'public/brand/logo-mark.svg'), 'utf8');
    expect(file).toBe(
      readFileSync(join(root, '../../packages/brand/assets/logo/mark.svg'), 'utf8'),
    );
    for (const d of [
      zornavoMark.ribbon.d,
      zornavoMark.gold.d,
      ...zornavoMark.facets.map((f) => f.d),
    ])
      expect(file).toContain(d);
  });
});
