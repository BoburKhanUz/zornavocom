import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FEATURED_ARTISTS_MAX, releaseTrackInputSchema, type Locale } from '@zornavo/shared';
import { I18nProvider } from '@zornavo/panel-ui';
import { dictionaries } from '@/lib/dictionaries';
import { mockGapsApi } from '@/lib/mock-api-gaps';
import { FeaturedArtistsField, moveArtist, sameArtists, withoutArtist } from './featured-artists';

const list = ['a', 'b', 'c'].map((id) => ({ id, name: `Artist ${id}` }));
const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');

const render = (value: { id: string; name: string }[], locale: Locale = 'en') =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(
        I18nProvider as (
          p: Omit<Parameters<typeof I18nProvider>[0], 'children'>,
        ) => ReturnType<typeof I18nProvider>,
        { initialLocale: locale, dictionaries },
        createElement(FeaturedArtistsField, { value, onChange: vi.fn(), primaryArtistId: 'p' }),
      ),
    ),
  );

describe('Ishtirokchi sanʼatkorlar', () => {
  it('tartib, solishtirish va asosiy sanʼatkorni chiqarish', () => {
    expect(ids(moveArtist(list, 2, -1))).toBe('acb');
    expect(ids(moveArtist(list, 0, 1))).toBe('bac');
    expect(moveArtist(list, 0, -1)).toBe(list);
    expect(moveArtist(list, 2, 1)).toBe(list);
    expect(ids(list)).toBe('abc');
    expect(sameArtists(list, [...list])).toBe(true);
    expect(sameArtists(list, moveArtist(list, 0, 1))).toBe(false);
    expect(sameArtists(list, list.slice(1))).toBe(false);
    expect(ids(withoutArtist(list, 'b'))).toBe('ac');
    expect(ids(withoutArtist(list, null))).toBe('abc');
  });

  it('nomlar matn sifatida, tugmalar nomli; chegarada qidiruv yopiladi', () => {
    const html = render([{ id: 'x', name: '<b>Ali</b>' }, list[0]]);
    expect(html).toContain('&lt;b&gt;Ali&lt;/b&gt;');
    expect(html).toContain('aria-label="Remove: Artist a"');
    expect(html).toContain('aria-label="Move up: Artist a"');
    expect(html).toContain('role="combobox"');
    // Bitta sanʼatkorda tartiblash tugmalari yoʻq
    expect(render([list[0]])).not.toContain('Move up');
    const many = Array.from({ length: FEATURED_ARTISTS_MAX }, (_, i) => ({
      id: `${i}`,
      name: `N${i}`,
    }));
    const full = render(many);
    expect(full).not.toContain('role="combobox"');
    expect(full).toContain(`up to ${FEATURED_ARTISTS_MAX} artists`);
  });

  it('uz, ru, en matnlari bor', () => {
    for (const l of ['uz-Latn', 'ru', 'en'] as const)
      expect(render(list, l)).not.toContain('featuredX.');
  });

  it('demo qidiruv natijasi yuborish sxemasiga mos', async () => {
    const found = await mockGapsApi(() => 'artist').searchArtists('sardor');
    expect(found.map((a) => a.name)).toEqual(['Sardor Tohir']);
    expect(
      releaseTrackInputSchema.shape.featuredArtists.safeParse(
        found.map(({ id, name }) => ({ id, name })),
      ).success,
    ).toBe(true);
  });
});
