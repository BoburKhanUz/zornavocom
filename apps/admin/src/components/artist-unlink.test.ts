import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { artistAccountUnlinkSchema } from '@zornavo/shared';
import { ApiRequestError, I18nProvider, createTranslator } from '@zornavo/panel-ui';
import { dictionaries } from '@/lib/dictionaries';
import { errorText } from '@/lib/api-ext/error-text';
import { unlinkReasonOk } from './artist-unlink';
import { ModerationFeatured } from './moderation-featured';

const render = (item: object, locale: 'uz-Latn' | 'ru' | 'en' = 'en') =>
  renderToStaticMarkup(
    createElement(
      I18nProvider as (
        p: Omit<Parameters<typeof I18nProvider>[0], 'children'>,
      ) => ReturnType<typeof I18nProvider>,
      { initialLocale: locale, dictionaries },
      createElement(ModerationFeatured, { item }),
    ),
  );
const track = (id: string, featuredArtists: object[]) => ({
  id,
  title: `Song ${id}`,
  featuredArtists,
});
const star = { id: 's', name: '<i>Star</i>', verified: true, managed: false };
const own = { id: 'o', name: 'Own', verified: false, managed: true };

describe('Hisobdan uzish', () => {
  it('sabab chegarasi API sxemasi bilan bir xil', () => {
    const userId = '66666666-6666-4666-8666-666666666666';
    for (const reason of ['', '  ab ', 'abc', 'x'.repeat(255), 'x'.repeat(256)])
      expect(unlinkReasonOk(reason)).toBe(
        artistAccountUnlinkSchema.safeParse({ userId, reason }).success,
      );
  });

  it('tugallanmagan toʻlov xatosi tushunarli matn bilan chiqadi', () => {
    const t = createTranslator(dictionaries.en as never) as never;
    const text = errorText(new ApiRequestError(409, 'ARTIST_PAYOUT_IN_PROGRESS', 'x'), t);
    expect(text).toContain('payout is still in progress');
  });
});

describe('Moderatsiyada ishtirokchilar', () => {
  it('begona sanʼatkor belgilanadi, nom matn sifatida chiqadi', () => {
    const html = render({ tracks: [track('1', [star, own]), track('2', [])] });
    expect(html).toContain('&lt;i&gt;Star&lt;/i&gt;');
    expect(html).toContain('Song 1');
    expect(html).not.toContain('Song 2');
    expect(html.split('consent not checked')).toHaveLength(2);
    expect(html).toContain('does not manage');
  });

  it('oʻz sanʼatkorida ogohlantirish yoʻq, ishtirokchisiz elementda blok yoʻq', () => {
    expect(render({ tracks: [track('1', [own])] })).not.toContain('consent not checked');
    expect(render({ tracks: [track('1', [])] })).toBe('');
    expect(render({})).toBe('');
    for (const l of ['uz-Latn', 'ru'] as const)
      expect(render({ tracks: [track('1', [star])] }, l)).not.toContain('xArtist.');
  });
});
