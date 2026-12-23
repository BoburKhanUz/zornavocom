/**
 * Mock kliplar va ringtonlar (faqat USE_MOCKS — demo/skrinshot). Treklar va artistlar `seed.ts` dan.
 */
import type { VideoType } from '@zornavo/shared';

const u = (prefix: string, n: number) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const mediaIds = {
  video: (n: number) => u('f', n),
  ringtone: (n: number) => u('7', n),
};

export interface SeedVideo {
  n: number;
  title: string;
  /** Bog'langan trek (`seed.TRACKS.n`); artist va muqova shu trekdan olinadi. */
  track: number;
  type: VideoType;
  source: 'upload' | 'youtube';
  durationSec: number | null;
  views: number;
  publishedAt: string;
  description: string | null;
}

export const VIDEOS: SeedVideo[] = [
  {
    n: 1,
    title: "Yomg'ir (Official Video)",
    track: 2,
    type: 'music_video',
    source: 'upload',
    durationSec: 201,
    views: 1_284_000,
    publishedAt: '2026-11-20T08:00:00Z',
    description: 'Rasmiy klip. Rejissyor: Aziz Rahimov. Toshkent, 2026.',
  },
  {
    n: 2,
    title: 'Ona (Lyric Video)',
    track: 1,
    type: 'lyric_video',
    source: 'upload',
    durationSec: 222,
    views: 642_500,
    publishedAt: '2026-12-14T08:00:00Z',
    description: null,
  },
  {
    n: 3,
    title: 'Malikam — jonli ijro',
    track: 3,
    type: 'live',
    source: 'youtube',
    durationSec: null,
    views: 318_900,
    publishedAt: '2026-10-02T08:00:00Z',
    description: 'Toshkent konsert zalidagi jonli ijro.',
  },
  {
    n: 4,
    title: "Yomg'ir — sahna ortidan",
    track: 2,
    type: 'behind_the_scenes',
    source: 'upload',
    durationSec: 284,
    views: 96_300,
    publishedAt: '2026-11-28T08:00:00Z',
    description: null,
  },
  {
    n: 5,
    title: 'Sevgi (Visualizer)',
    track: 5,
    type: 'visualizer',
    source: 'upload',
    durationSec: 189,
    views: 44_100,
    publishedAt: '2026-12-01T08:00:00Z',
    description: null,
  },
];

export interface SeedRingtone {
  n: number;
  title: string;
  track: number;
  durationSec: number;
  downloads: number;
}

export const RINGTONES: SeedRingtone[] = [
  { n: 1, title: "Yomg'ir — naqarot", track: 2, durationSec: 30, downloads: 12_400 },
  { n: 2, title: "Yomg'ir (intro)", track: 2, durationSec: 20, downloads: 3_150 },
  { n: 3, title: 'Ona — naqarot', track: 1, durationSec: 28, downloads: 8_720 },
  { n: 4, title: 'Malikam', track: 3, durationSec: 30, downloads: 5_030 },
];

/** Mock: bepul foydalanuvchi uchun limit (haqiqiy qiymat API `settings.ringtone_free_downloads` dan). */
export const MOCK_RINGTONE_FREE_LIMIT = 3;
export const MOCK_RINGTONE_PERIOD_DAYS = 30;
