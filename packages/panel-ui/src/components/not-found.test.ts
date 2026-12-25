import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { commonEn, commonRu, commonUz } from '../i18n/common';
import { I18nProvider } from '../i18n/provider';
import { translitMessages } from '@zornavo/shared';
import { NotFoundView } from './not-found';

vi.mock('next/link', () => ({
  default: ({ href, children, ...p }: { href: string; children: unknown }) =>
    createElement('a', { href, ...p }, children as never),
}));

const dicts = {
  'uz-Latn': commonUz,
  'uz-Cyrl': translitMessages(commonUz),
  ru: commonRu,
  en: commonEn,
} as never;
const render = (locale: 'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en') =>
  renderToStaticMarkup(
    createElement(I18nProvider, {
      initialLocale: locale,
      dictionaries: dicts,
      children: createElement(NotFoundView, { product: 'Admin' }),
    }),
  );

describe('NotFoundView (brendlangan 404)', () => {
  it('4 tilda matn, 404 va bosh sahifa havolasi', () => {
    expect(render('en')).toContain('Page not found');
    expect(render('ru')).toContain('Страница не найдена');
    expect(render('uz-Latn')).toContain('Sahifa topilmadi');
    expect(render('uz-Cyrl')).toContain('Саҳифа топилмади');
    const html = render('en');
    expect(html).toContain('404');
    expect(html).toContain('href="/"');
    expect(html).toContain('Go to home');
    expect(html).toContain('Admin');
  });
});
