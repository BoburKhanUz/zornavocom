import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/** `public/sw.js` ni soxta ServiceWorker muhitida ishga tushiradi va `fetch` ishlovchisini qaytaradi. */
function loadSw() {
  const code = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf8');
  const handlers: Record<string, (e: unknown) => void> = {};
  const store = new Map<string, Response>();
  const cache = {
    match: vi.fn(async (r: Request) => store.get(r.url)),
    put: vi.fn(async (r: Request, res: Response) => void store.set(r.url, res)),
    keys: vi.fn(async () => [...store.keys()].map((u) => new Request(u))),
    delete: vi.fn(async (r: Request) => store.delete(r.url)),
  };
  const self = {
    location: new URL('https://zornavo.com/'),
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  const caches = { open: vi.fn(async () => cache), keys: vi.fn(async () => []), delete: vi.fn() };
  const fetchMock = vi.fn(async () => new Response('x', { status: 200 }));
  new Function('self', 'caches', 'fetch', code)(self, caches, fetchMock);
  const fire = (url: string, init: RequestInit = {}) => {
    const respondWith = vi.fn();
    handlers.fetch!({ request: new Request(url, init), respondWith, waitUntil: vi.fn() });
    return respondWith;
  };
  return { fire, handlers };
}

describe('service worker (faqat statik kesh)', () => {
  it("hash'langan statik fayllar va ikonkalar keshlanadi", () => {
    const { fire } = loadSw();
    expect(fire('https://zornavo.com/_next/static/chunks/app.js')).toHaveBeenCalledOnce();
    expect(fire('https://zornavo.com/icons/icon-192.png')).toHaveBeenCalledOnce();
    expect(fire('https://zornavo.com/icon.svg')).toHaveBeenCalledOnce();
  });

  it("HTML, API, boshqa domenlar, media va GET bo'lmagan so'rovlar keshlanmaydi", () => {
    const { fire } = loadSw();
    for (const url of [
      'https://zornavo.com/',
      'https://zornavo.com/library',
      'https://zornavo.com/playlist/1?collab=abc',
      'https://api.zornavo.com/me',
      'https://api.zornavo.com/media/keys/123',
      'https://cdn.zornavo.com/hls/a/1/normal/index.m3u8',
      'https://zornavo.com/audio/demo-1/index.m3u8',
      'https://zornavo.com/manifest.webmanifest',
    ])
      expect(fire(url), url).not.toHaveBeenCalled();
    expect(
      fire('https://zornavo.com/_next/static/x.js', { method: 'POST' }),
    ).not.toHaveBeenCalled();
    expect(
      fire('https://zornavo.com/_next/static/x.js', { headers: { range: 'bytes=0-' } }),
    ).not.toHaveBeenCalled();
  });
});
