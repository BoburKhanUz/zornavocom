import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fns = {
  artist: vi.fn(),
  album: vi.fn(),
  track: vi.fn(),
  playlist: vi.fn(),
  genre: vi.fn(),
  social: { mood: vi.fn() },
  videos: { get: vi.fn() },
};
vi.mock('./ssr/server-api', () => ({ serverApi: () => fns }));
const requestHeaders = { value: new Headers() };
const session = { value: false };
vi.mock('next/headers', () => ({
  headers: async () => requestHeaders.value,
  cookies: async () => ({ has: () => session.value }),
}));
const locale = { value: 'uz-Latn' };
vi.mock('next-intl/server', () => ({ getLocale: async () => locale.value }));

const { clipDescription, entityMetadata, pageMetadata } = await import('./metadata');
const { resetSsrCache } = await import('./ssr/ssr-cache');
const { ApiError } = await import('./api/errors');

const notFoundError = () =>
  new ApiError({ statusCode: 404, code: 'NOT_FOUND', message: 'Topilmadi' });
const track = {
  id: 't1',
  title: 'Yomgʻir',
  artists: [{ id: 'a1', name: 'Rayhon' }],
  coverUrl: 'https://cdn.test/c.jpg',
  durationSec: 222,
  genre: { name: 'Estrada' },
  releaseDate: '2026-05-01',
};
const { resetGuestAccessCache } = await import('./guest-access-server');

describe('entityMetadata', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestHeaders.value = new Headers();
    session.value = false;
    locale.value = 'uz-Latn';
    resetSsrCache();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetGuestAccessCache();
  });

  it('trek: sarlavha, tavsif, canonical, OG turi va rasm', async () => {
    fns.track.mockResolvedValue(track);
    const m = await entityMetadata('track', 't1');
    expect(m.title).toBe('Yomgʻir — Rayhon');
    expect(m.description).toBe(
      'Yomgʻir — Rayhon ijrosidagi qoʻshiq. Janri: Estrada. Davomiyligi: 3:42. Chiqqan yili: 2026. ZoʻrNavoda tinglang.',
    );
    expect(m.openGraph).toMatchObject({
      type: 'music.song',
      url: '/track/t1',
      images: [{ url: 'https://cdn.test/c.jpg', alt: 'Yomgʻir — Rayhon — muqova' }],
    });
    // Kvadrat muqova keng kartada kesilib qoladi.
    expect(m.twitter).toMatchObject({ card: 'summary' });
    expect(m.robots).toBeUndefined();
  });

  it('tavsif 4 tilda har xil', async () => {
    fns.track.mockResolvedValue(track);
    const seen = new Set<string>();
    for (const l of ['uz-Latn', 'uz-Cyrl', 'ru', 'en']) {
      locale.value = l;
      seen.add((await entityMetadata('track', 't1')).description!);
    }
    expect(seen.size).toBe(4);
  });

  it('slug bilan ochilsa ham canonical — obyektning yagona manzili (video — slug)', async () => {
    fns.track.mockResolvedValue(track);
    expect((await entityMetadata('track', 'yomgir-rayhon')).alternates).toEqual({
      canonical: '/track/t1',
      languages: {
        uz: '/track/t1?lang=uz',
        'uz-Cyrl': '/track/t1?lang=uz-Cyrl',
        ru: '/track/t1?lang=ru',
        en: '/track/t1?lang=en',
        'x-default': '/track/t1',
      },
    });
    fns.videos.get.mockResolvedValue({
      id: 'v1',
      slug: 'ona',
      title: 'Ona',
      artists: [{ name: 'Konsta' }],
      description: null,
      thumbnailUrl: null,
    });
    const v = await entityMetadata('video', 'uuid-1');
    expect(v.alternates?.canonical).toBe('/video/ona');
    expect(v.openGraph).toMatchObject({ images: [{ url: '/opengraph-image.png' }] });
  });

  it("bo'sh janr va artist indekslanmaydi", async () => {
    const genre = {
      id: 'g1',
      name: 'Maqom',
      topTracks: [],
      albums: [],
      artists: [],
      playlists: [],
    };
    fns.genre.mockResolvedValue(genre);
    const m = await entityMetadata('genre', 'g1');
    expect(m.title).toBe('Maqom');
    expect(m.robots).toEqual({ index: false, follow: true });
    resetSsrCache();
    fns.genre.mockResolvedValue({ ...genre, topTracks: [track] });
    expect((await entityMetadata('genre', 'g1')).robots).toBeUndefined();
  });

  it("yo'q obyekt: mehmonga haqiqiy 404, kirgan foydalanuvchiga emas (o'z yopiq pleylisti)", async () => {
    fns.playlist.mockRejectedValue(notFoundError());
    await expect(entityMetadata('playlist', 'p9')).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
    session.value = true;
    expect(Object.keys(await entityMetadata('playlist', 'p9'))).toEqual(['alternates']);
  });

  it('API ishlamasa faqat canonical va hreflang qoladi (umumiy sarlavha, 404 emas)', async () => {
    fns.album.mockRejectedValue(new Error('timeout'));
    const m = await entityMetadata('album', 'a b');
    expect(Object.keys(m)).toEqual(['alternates']);
    expect(m.alternates?.canonical).toBe('/album/a%20b');
    expect(m.alternates?.languages).toMatchObject({
      ru: '/album/a%20b?lang=ru',
      'x-default': '/album/a%20b',
    });
  });

  it("bir vaqtdagi va ketma-ket so'rovlar API'ga bir marta boradi", async () => {
    fns.track.mockResolvedValue(track);
    await Promise.all([entityMetadata('track', 't1'), entityMetadata('track', 't1')]);
    await entityMetadata('track', 't1');
    expect(fns.track).toHaveBeenCalledTimes(1);
  });

  it("ro'yxat sahifasi: o'z tavsifi va OG manzili; qidiruv — noindex", async () => {
    const c = await pageMetadata('/charts', 'Chartlar', 'charts');
    expect(c.openGraph).toMatchObject({ url: '/charts', title: 'Chartlar' });
    expect(c.robots).toBeUndefined();
    const q = await pageMetadata('/search', 'Qidiruv', 'search', { index: false });
    expect(q.robots).toEqual({ index: false, follow: true });
    expect(q.description).not.toBe(c.description);
  });

  it("tavsif 160 belgidan oshmaydi va so'z o'rtasidan kesilmaydi", () => {
    const out = clipDescription('soʻz '.repeat(80));
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out).toMatch(/soʻz…$/);
    expect(clipDescription('qisqa\n matn')).toBe('qisqa matn');
  });

  it("?lang= bilan ochilgan sahifa: canonical o'sha til manzili (OG url ham)", async () => {
    requestHeaders.value = new Headers({ 'x-zornavo-lang': 'uz-Cyrl' });
    fns.artist.mockResolvedValue({
      id: 'r1',
      name: 'Rayhon',
      bio: null,
      avatarUrl: null,
      topTracks: [track],
      albums: [],
    });
    const m = await entityMetadata('artist', 'r1');
    expect(m.alternates?.canonical).toBe('/artist/r1?lang=uz-Cyrl');
    expect(m.openGraph?.url).toBe('/artist/r1?lang=uz-Cyrl');
    expect(Object.keys(m.alternates?.languages ?? {})).toHaveLength(5);
  });

  it("\"faqat akkaunt bilan\" rejimi: login'ga yo'naltiriladigan sahifada hreflang yo'q", async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.zornavo.test');
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'false');
    vi.stubEnv('USE_MOCKS', 'false');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ guest_access_web: false }), { status: 200 })),
    );
    fns.playlist.mockResolvedValue({
      id: 'p1',
      title: 'Top',
      description: null,
      coverUrl: null,
      tracks: [],
    });
    const m = await entityMetadata('playlist', 'p1');
    expect(m.alternates).toEqual({ canonical: '/playlist/p1' });
  });
});
