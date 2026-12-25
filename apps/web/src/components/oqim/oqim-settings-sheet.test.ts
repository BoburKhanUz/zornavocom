import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { OQIM_ACTIVITIES, OQIM_DEFAULT_SETTINGS } from '@zornavo/shared';
import messages from '@/messages/uz-Latn.json';

vi.mock('./sky/oqim-sky', () => ({ OqimSky: () => null }));
vi.mock('next/link', () => ({
  default: (p: { children: unknown }) => createElement('a', null, p.children as never),
}));
const { OqimSettingsSheet, breakAfterSlash } = await import('./oqim-settings-sheet');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Toʻlqin sozlamalari — mashgʻulot plitkalari', () => {
  it('"/" dan keyin boʻlinish nuqtasi (soʻz oʻrtasida emas)', () => {
    expect(breakAfterSlash('Bayram/Toʻy')).toBe('Bayram/\u200BToʻy');
    expect(breakAfterSlash('Uyqu')).toBe('Uyqu');
  });

  it('barcha 7 plitka qatorlarga oʻraladigan gridda (gorizontal yashirin scroll yoʻq)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        createElement(
          NextIntlClientProvider,
          { locale: 'uz-Latn', messages, timeZone: 'Asia/Tashkent' } as unknown as Parameters<
            typeof NextIntlClientProvider
          >[0],
          createElement(OqimSettingsSheet, {
            open: true,
            onClose: () => undefined,
            canTune: true,
            initial: OQIM_DEFAULT_SETTINGS,
            onApply: () => undefined,
          }),
        ),
      ),
    );
    const grid = document.querySelector('[data-testid="oqim-activities"]')!;
    expect(grid).not.toBeNull();
    expect(grid.className).toContain('grid');
    expect(grid.className).not.toContain('overflow-x-auto');
    expect(grid.querySelectorAll('button')).toHaveLength(OQIM_ACTIVITIES.length);
    act(() => root.unmount());
    host.remove();
  });
});
