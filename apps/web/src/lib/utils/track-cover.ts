import type { TrackSummary } from '@zornavo/shared';

/**
 * Albom treklarida o'z muqovasi bo'lmasa (API `coverUrl: null` — masalan reliz hali "asosiy" nashr emas yoki trek
 * boshqa relizda ham bor), albom muqovasi qo'yiladi. Navbat elementi shu trekdan quriladi — pleyer paneli muqovani
 * darhol ko'rsatadi.
 */
export function withAlbumCover<T extends { coverUrl: string | null; tracks: TrackSummary[] }>(
  album: T,
): T {
  if (!album.coverUrl || album.tracks.every((t) => t.coverUrl)) return album;
  return {
    ...album,
    tracks: album.tracks.map((t) => (t.coverUrl ? t : { ...t, coverUrl: album.coverUrl })),
  };
}
