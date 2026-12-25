import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { translitMessages } from '@zornavo/shared';
import { commonEn, commonRu, commonUz } from '../i18n/common';
import { I18nProvider } from '../i18n/provider';

// sonner'ning yopish tugmasi va hudud yorligʻi standart holda inglizcha ("Close toast", "Notifications").
vi.mock('sonner', () => ({
  Toaster: (p: { containerAriaLabel?: string; toastOptions?: { closeButtonAriaLabel?: string } }) =>
    createElement('section', {
      'aria-label': p.containerAriaLabel,
      'data-close-label': p.toastOptions?.closeButtonAriaLabel,
    }),
  toast: Object.assign(() => undefined, { error: () => undefined, success: () => undefined }),
}));

const { Toaster } = await import('./feedback');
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
      children: createElement(Toaster),
    }),
  );

describe('Toaster — yopish tugmasi aria-label 4 tilda', () => {
  it.each([
    ['uz-Latn', 'Bildirishnomani yopish', 'Bildirishnomalar'],
    ['uz-Cyrl', 'Билдиришномани ёпиш', 'Билдиришномалар'],
    ['ru', 'Закрыть уведомление', 'Уведомления'],
    ['en', 'Close notification', 'Notifications'],
  ] as const)('%s', (locale, close, region) => {
    const html = render(locale);
    expect(html).toContain(`data-close-label="${close}"`);
    expect(html).toContain(`aria-label="${region}"`);
    expect(html).not.toContain('Close toast');
  });
});
