import type { TrackSummary } from '@zornavo/shared';
import { describe, expect, it } from 'vitest';
import { withAlbumCover } from './track-cover';

const tr = (id: string, coverUrl: string | null): TrackSummary => ({
  id,
  title: id,
  durationSec: 1,
  explicit: false,
  coverUrl,
  artists: [],
  album: null,
  playCount: 0,
});

describe('withAlbumCover — navbat elementi muqovasi', () => {
  it('muqovasiz treklarga albom muqovasi qoʻyiladi, oʻz muqovasi saqlanadi', () => {
    const a = withAlbumCover({
      coverUrl: 'https://cdn/a.jpg',
      tracks: [tr('1', null), tr('2', 'https://cdn/t2.jpg')],
    });
    expect(a.tracks.map((t) => t.coverUrl)).toEqual(['https://cdn/a.jpg', 'https://cdn/t2.jpg']);
  });
  it('oʻzgarish kerak boʻlmasa — oʻsha obyekt (kesh barqaror)', () => {
    const full = { coverUrl: 'https://cdn/a.jpg', tracks: [tr('1', 'https://cdn/t.jpg')] };
    expect(withAlbumCover(full)).toBe(full);
    const noCover = { coverUrl: null, tracks: [tr('1', null)] };
    expect(withAlbumCover(noCover)).toBe(noCover);
  });
});
