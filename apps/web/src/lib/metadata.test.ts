import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const { entityMetadata } = await import('./metadata');

describe('entityMetadata', () => {
  beforeEach(() => vi.clearAllMocks());

  it('trek: sarlavha, canonical, OG turi va rasm', async () => {
    fns.track.mockResolvedValue({ title: 'Yomgʻir', artists: [{ name: 'Rayhon' }], coverUrl: 'https://cdn.test/c.jpg' });
    const m = await entityMetadata('track', 't1');
    expect(m.title).toBe('Yomgʻir — Rayhon');
    expect(m.alternates?.canonical).toBe('/track/t1');
    expect(m.openGraph).toMatchObject({ type: 'music.song', url: '/track/t1', images: ['https://cdn.test/c.jpg'] });
  });

  it('janr va kayfiyat: nomi sarlavhada', async () => {
    fns.genre.mockResolvedValue({ name: 'Maqom' });
    fns.social.mood.mockResolvedValue({ name: 'Quvnoq' });
    expect((await entityMetadata('genre', 'g1')).title).toBe('Maqom');
    expect((await entityMetadata('mood', 'm1')).alternates?.canonical).toBe('/mood/m1');
  });

  it('video: canonical slug bo\'yicha', async () => {
    fns.videos.get.mockResolvedValue({ slug: 'ona', title: 'Ona', artists: [{ name: 'Konsta' }], description: null, thumbnailUrl: null });
    const m = await entityMetadata('video', 'uuid-1');
    expect(m.alternates?.canonical).toBe('/video/ona');
  });

  it('xatoda faqat canonical qoladi (umumiy sarlavha)', async () => {
    fns.album.mockRejectedValue(new Error('404'));
    expect(await entityMetadata('album', 'a b')).toEqual({ alternates: { canonical: '/album/a%20b' } });
  });
});
