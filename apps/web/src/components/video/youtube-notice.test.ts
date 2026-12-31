import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import type { VideoSummary } from '@zornavo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/uz-Latn.json';
import { VideoPlayer } from './video-player';

const play = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({
  api: { videos: { play, reportView: vi.fn(async () => undefined) } },
  isApiError: () => false,
}));
vi.mock('@/hooks/use-library', () => ({ useIsAuthed: () => true }));
vi.mock('@/stores/player-instance', () => ({
  getPlayerStore: () => ({ getState: () => ({ pause: vi.fn() }) }),
}));
vi.mock('./video-card', () => ({ VideoThumb: () => null }));
vi.mock('./video-ad-overlay', () => ({ VideoAdOverlay: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const video = {
  id: 'v1',
  title: 'Klip',
  source: 'youtube',
  durationSec: 60,
  thumbnailUrl: null,
} as VideoSummary;
let root: Root;
let box: HTMLDivElement;

const mount = (autoStart = false) =>
  act(async () =>
    root.render(
      createElement(
        NextIntlClientProvider,
        { locale: 'uz-Latn', messages } as unknown as ComponentProps<typeof NextIntlClientProvider>,
        createElement(VideoPlayer, { video, autoStart }),
      ),
    ),
  );
const click = (label: string) =>
  act(async () => {
    const b = [...box.querySelectorAll('button')].find(
      (x) => x.textContent?.includes(label) || x.getAttribute('aria-label')?.includes(label),
    );
    if (!b) throw new Error(`tugma topilmadi: ${label}`);
    b.click();
  });
const notice = () => box.querySelector('[data-testid="youtube-notice"]');

beforeEach(() => {
  play.mockReset().mockResolvedValue({
    kind: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
  });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

describe('YouTube klipi — rozilikdan oldin Googlega soʻrov yoʻq', () => {
  it('ijro bosilsa avval ogohlantirish; bekor qilinsa hech narsa yuklanmaydi; davom etilsa iframe', async () => {
    await mount();
    await act(async () => box.querySelector('button')!.click());
    expect(notice()).not.toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(box.querySelector('iframe')).toBeNull();

    await click(messages.video.youtubeNotice.cancel);
    expect(notice()).toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(box.querySelector('iframe')).toBeNull();

    await act(async () => box.querySelector('button')!.click());
    await click(messages.video.youtubeNotice.continue);
    expect(play).toHaveBeenCalledTimes(1);
    expect(box.querySelector('iframe')?.src).toContain('https://www.youtube-nocookie.com/embed/');
  });

  it('avtomatik boshlanishda ham ogohlantirish chetlab oʻtilmaydi', async () => {
    await mount(true);
    expect(notice()).not.toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(box.querySelector('iframe')).toBeNull();
  });
});
