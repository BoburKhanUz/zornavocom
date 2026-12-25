import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CoverImage } from './cover-image';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
afterEach(() => host?.remove());

function mount(src: string | null) {
  host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = (s: string | null) =>
    act(() => root.render(createElement(CoverImage, { src: s, alt: '' })));
  return { render, ready: render(src) };
}

describe('CoverImage — pleyer paneli muqovasi', () => {
  it('xato rasmdan keyin yangi trek muqovasi koʻrsatiladi (holat manzilga bogʻliq)', async () => {
    const m = mount('https://cdn.test/a.jpg');
    await m.ready;
    await act(async () => host.querySelector('img')!.dispatchEvent(new Event('error')));
    expect(host.querySelector('img')).toBeNull();
    await m.render('https://cdn.test/b.jpg');
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/b.jpg');
  });

  it('keshdagi (allaqachon yuklangan) rasm darhol koʻrinadi — onLoad kutilmaydi', async () => {
    const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
    const nw = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth');
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', {
      configurable: true,
      get: () => 600,
    });
    try {
      const m = mount('https://cdn.test/c.jpg');
      await m.ready;
      expect(host.querySelector('img')!.className).toContain('opacity-100');
    } finally {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', complete!);
      Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', nw!);
    }
  });
});
