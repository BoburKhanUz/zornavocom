import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { brand } from '@zornavo/brand';
import { Logo, Wordmark } from './logo';

describe('Wordmark', () => {
  it("odatda role=img + brand.name, ʻ oltin", () => {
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
    expect(html.match(/<svg/g)).toHaveLength(2);
  });
});
