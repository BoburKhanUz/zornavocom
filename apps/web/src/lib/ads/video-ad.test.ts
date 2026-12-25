import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import type { VideoAd } from '@zornavo/shared';
import { describe, expect, it, vi } from 'vitest';
import { VideoAdOverlay } from '@/components/video/video-ad-overlay';
import en from '@/messages/en.json';
import uzLatn from '@/messages/uz-Latn.json';
import { createVideoAdSession } from './video-ad';

const ad = (o: Partial<VideoAd> = {}): VideoAd => ({
  token: 'tok-1234567890',
  creativeId: '00000000-0000-4000-9000-000000000004',
  campaignId: '00000000-0000-4000-9000-000000000010',
  format: 'video',
  placement: 'video_preroll',
  title: 'Brend',
  body: null,
  clickUrl: 'https://example.uz/aksiya',
  mediaUrl: 'https://cdn.test/ads/master.m3u8?sig=1',
  durationMs: 15_000,
  skippableAfterMs: 5_000,
  ...o,
});

function fakeApi() {
  const calls: { kind: string; body: unknown }[] = [];
  const api = {
    impression: vi.fn(
      async (b: unknown) => (calls.push({ kind: 'impression', body: b }), { recorded: true }),
    ),
    event: vi.fn(
      async (b: unknown) => (calls.push({ kind: 'event', body: b }), { recorded: true }),
    ),
    click: vi.fn(
      async (token: string) => (
        calls.push({ kind: 'click', body: token }),
        { recorded: true, clickUrl: null }
      ),
    ),
  };
  return { api, calls };
}

describe('video pre-roll sessiyasi', () => {
  it('impression faqat boshlanganda va bir marta; tugaganda complete (viewedMs bilan)', async () => {
    const { api, calls } = fakeApi();
    const s = createVideoAdSession(ad(), { api: () => api });
    expect(calls).toEqual([]);
    s.started();
    s.started();
    expect(s.ended(15_200.4)).toBe('completed');
    expect(s.ended(16_000)).toBe('completed'); // takroriy — yuborilmaydi
    await Promise.resolve();
    expect(calls).toEqual([
      { kind: 'impression', body: { token: 'tok-1234567890', completed: false, skipped: false } },
      { kind: 'event', body: { token: 'tok-1234567890', event: 'complete', viewedMs: 15_200 } },
    ]);
  });

  it('skip faqat skippableAfterMs dan keyin; o‘tkazib bo‘lmaydigan reklama (null) — hech qachon', () => {
    const { api, calls } = fakeApi();
    const s = createVideoAdSession(ad(), { api: () => api });
    s.started();
    expect(s.clock(1_200)).toEqual({ remainingSec: 14, canSkip: false, skipInSec: 4 });
    expect(s.skip(4_999)).toBe(false);
    expect(s.outcome).toBeNull();
    expect(s.skip(5_000)).toBe(true);
    expect(s.outcome).toBe('skipped');
    expect(calls.at(-1)).toEqual({
      kind: 'event',
      body: { token: 'tok-1234567890', event: 'skip', viewedMs: 5_000 },
    });
    const locked = createVideoAdSession(ad({ skippableAfterMs: null }), { api: () => api });
    locked.started();
    expect(locked.skip(14_000)).toBe(false);
    expect(locked.clock(14_000).canSkip).toBe(false);
  });

  it('boshlanmasdan xato — hech narsa yuborilmaydi (impression ham, event ham)', () => {
    const { api, calls } = fakeApi();
    const s = createVideoAdSession(ad(), { api: () => api });
    expect(s.failed(0)).toBe('failed');
    s.started(); // kech kelgan `playing` — e'tiborsiz
    expect(calls).toEqual([]);
  });

  it('boshlangandan keyin xato — skip sifatida yakunlanadi', () => {
    const { api, calls } = fakeApi();
    const s = createVideoAdSession(ad(), { api: () => api });
    s.started();
    expect(s.failed(2_000)).toBe('skipped');
    expect(calls.map((c) => c.kind)).toEqual(['impression', 'event']);
  });

  it('bosish: qayd etiladi; faqat http(s) havola ochiladi (javascript:, data: — yo‘q)', async () => {
    const { api } = fakeApi();
    const open = vi.fn();
    await createVideoAdSession(ad(), { api: () => api, openUrl: open }).click();
    expect(api.click).toHaveBeenCalledWith('tok-1234567890');
    expect(open).toHaveBeenCalledWith('https://example.uz/aksiya');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'intent://x', null]) {
      const s = createVideoAdSession(ad({ clickUrl: bad }), { api: () => api, openUrl: open });
      expect(s.clickUrl).toBeNull();
      open.mockClear();
      await s.click();
      expect(open).not.toHaveBeenCalled();
    }
  });
});

describe('VideoAdOverlay — render (a11y, xavfsiz havola)', () => {
  const render = (a: VideoAd, messages: Record<string, unknown> = uzLatn, locale = 'uz-Latn') =>
    new DOMParser().parseFromString(
      `<body>${renderToStaticMarkup(
        createElement(
          NextIntlClientProvider,
          {
            locale,
            messages: messages as never,
            timeZone: 'Asia/Tashkent',
          } as unknown as ComponentProps<typeof NextIntlClientProvider>,
          createElement(VideoAdOverlay, { ad: a, onDone: () => undefined }),
        ),
      )}</body>`,
      'text/html',
    ).body;

  it('belgilangan hudud, "Reklama" yorlig‘i, o‘tkazish tugmasi hisoblagich bilan o‘chirilgan', () => {
    const el = render(ad());
    const region = el.querySelector('[role="region"]')!;
    expect(region.getAttribute('aria-label')).toBe('Klip oldidan reklama');
    expect(el.textContent).toContain('Reklama');
    const skip = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('oʻtkazish'),
    )!;
    expect(skip.hasAttribute('disabled')).toBe(true);
    expect(skip.textContent).toBe('5 soniyadan keyin oʻtkazish');
    expect(el.querySelector('[aria-live="polite"]')).not.toBeNull();
    expect(el.querySelector('button[aria-label="Reklama ovozini oʻchirish"]')).not.toBeNull();
  });

  it('bosish havolasi: yangi oyna, rel="noopener noreferrer sponsored"; xavfli sxema — havola yo‘q', () => {
    const link = render(ad()).querySelector('a[target="_blank"]')!;
    expect(link.getAttribute('href')).toBe('https://example.uz/aksiya');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer sponsored');
    expect(
      render(ad({ clickUrl: 'javascript:alert(1)' })).querySelector('a[target="_blank"]'),
    ).toBeNull();
  });

  it('o‘tkazib bo‘lmaydigan reklama — skip tugmasi yo‘q; inglizcha matnlar', () => {
    const el = render(ad({ skippableAfterMs: null }), en, 'en');
    expect(el.textContent).not.toMatch(/Skip/);
    expect(el.querySelector('[role="region"]')!.getAttribute('aria-label')).toBe(
      'Ad before the video',
    );
  });
});
