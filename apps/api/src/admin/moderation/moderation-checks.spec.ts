import { buildChecks } from './moderation-checks';

const cover = (width: number, height = width) =>
  buildChecks({
    needsCover: true,
    cover: { width, height },
    tracks: [],
    isrcConflicts: 0,
    needsAudio: false,
  }).find((c) => c.code === 'cover_size')?.status;

describe('muqova o‘lchami', () => {
  it('1000×1000 va undan katta kvadrat o‘tadi, kichigi yiqiladi, kvadrat bo‘lmasa ogohlantiradi', () => {
    expect(cover(1000)).toBe('pass');
    expect(cover(3000)).toBe('pass');
    expect(cover(999)).toBe('fail');
    expect(cover(1600, 1200)).toBe('warn');
  });
});
