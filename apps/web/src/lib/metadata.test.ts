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
vi.mock('./api', () => ({ api: fns }));
const requestHeaders = { value: new Headers() };
vi.mock('next/headers', () => ({ headers: async () => requestHeaders.value }));

const { entityMetadata } = await import('./metadata');
const { resetGuestAccessCache } = await import('./guest-access-server');

describe('entityMetadata', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestHeaders.value = new Headers();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetGuestAccessCache();
  });

  it('trek: sarlavha, canonical, OG turi va rasm', async () => {
    fns.track.mockResolvedValue({
      title: 'Yomgʻir',
      artists: [{ name: 'Rayhon' }],
      coverUrl: 'https://cdn.test/c.jpg',
    });
    const m = await entityMetadata('track', 't1');
    expect(m.title).toBe('Yomgʻir — Rayhon');
    expect(m.alternates?.canonical).toBe('/track/t1');
    expect(m.openGraph).toMatchObject({
      type: 'music.song',
      url: '/track/t1',
      images: ['https://cdn.test/c.jpg'],
    });
  });

  it('janr va kayfiyat: nomi sarlavhada', async () => {
    fns.genre.mockResolvedValue({ name: 'Maqom' });
    fns.social.mood.mockResolvedValue({ name: 'Quvnoq' });
    expect((await entityMetadata('genre', 'g1')).title).toBe('Maqom');
    expect((await entityMetadata('mood', 'm1')).alternates?.canonical).toBe('/mood/m1');
  });

  it("video: canonical slug bo'yicha", async () => {
    fns.videos.get.mockResolvedValue({
      slug: 'ona',
      title: 'Ona',
      artists: [{ name: 'Konsta' }],
      description: null,
      thumbnailUrl: null,
    });
    const m = await entityMetadata('video', 'uuid-1');
    expect(m.alternates?.canonical).toBe('/video/ona');
  });

  it('xatoda faqat canonical va hreflang qoladi (umumiy sarlavha)', async () => {
    fns.album.mockRejectedValue(new Error('404'));
    const m = await entityMetadata('album', 'a b');
    expect(Object.keys(m)).toEqual(['alternates']);
    expect(m.alternates?.canonical).toBe('/album/a%20b');
    expect(m.alternates?.languages).toMatchObject({
      ru: '/album/a%20b?lang=ru',
      'x-default': '/album/a%20b',
    });
  });

  it('dinamik sahifa (trek): 4 til + x-default hreflang, parametrsiz canonical', async () => {
    fns.track.mockResolvedValue({ title: 'Ona', artists: [{ name: 'Konsta' }], coverUrl: null });
    const m = await entityMetadata('track', 't1');
    expect(m.alternates).toEqual({
      canonical: '/track/t1',
      languages: {
        uz: '/track/t1?lang=uz',
        'uz-Cyrl': '/track/t1?lang=uz-Cyrl',
        ru: '/track/t1?lang=ru',
        en: '/track/t1?lang=en',
        'x-default': '/track/t1',
      },
    });
  });

  it("?lang= bilan ochilgan sahifa: canonical o'sha til manzili (OG url ham)", async () => {
    requestHeaders.value = new Headers({ 'x-zornavo-lang': 'uz-Cyrl' });
    fns.artist.mockResolvedValue({ name: 'Rayhon', bio: null, avatarUrl: null });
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
    fns.playlist.mockResolvedValue({ title: 'Top', description: null, coverUrl: null });
    const m = await entityMetadata('playlist', 'p1');
    expect(m.alternates).toEqual({ canonical: '/playlist/p1' });
  });
});
