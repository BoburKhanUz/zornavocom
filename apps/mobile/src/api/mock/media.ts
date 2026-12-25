/**
 * Mock kliplar va ringtonlar (USE_MOCKS — demo/skrinshot). Treklar va artistlar `data.ts` dan.
 */
import type {
  RingtoneSummary,
  VideoAd,
  VideoDetail,
  VideoSummary,
  VideoType,
} from '@zornavo/shared';
import { TRACKS, mockId } from './data';

interface RawVideo {
  n: number;
  title: string;
  track: number;
  type: VideoType;
  source: 'upload' | 'youtube';
  sec: number | null;
  views: number;
  date: string;
  description: string | null;
}

const RAW_VIDEOS: RawVideo[] = [
  {
    n: 1,
    title: 'Yomgʻir (Official Video)',
    track: 2,
    type: 'music_video',
    source: 'upload',
    sec: 201,
    views: 1_284_000,
    date: '2026-11-20',
    description: 'Rasmiy klip. Toshkent, 2026.',
  },
  {
    n: 2,
    title: 'Ona (Lyric Video)',
    track: 1,
    type: 'lyric_video',
    source: 'upload',
    sec: 222,
    views: 642_500,
    date: '2026-12-14',
    description: null,
  },
  {
    n: 3,
    title: 'Malikam — jonli ijro',
    track: 3,
    type: 'live',
    source: 'youtube',
    sec: null,
    views: 318_900,
    date: '2026-10-02',
    description: 'Konsert zalidagi jonli ijro.',
  },
  {
    n: 4,
    title: 'Qizaloq — sahna ortidan',
    track: 11,
    type: 'behind_the_scenes',
    source: 'upload',
    sec: 284,
    views: 96_300,
    date: '2026-11-28',
    description: null,
  },
  {
    n: 5,
    title: 'Sevgi (Visualizer)',
    track: 13,
    type: 'visualizer',
    source: 'upload',
    sec: 189,
    views: 44_100,
    date: '2026-12-01',
    description: null,
  },
];

const trackOf = (n: number) => TRACKS[n - 1]!;

export const MOCK_VIDEOS: VideoSummary[] = RAW_VIDEOS.map((v) => {
  const t = trackOf(v.track);
  return {
    id: mockId('a6', v.n),
    slug: `video-${v.n}`,
    title: v.title,
    type: v.type,
    source: v.source,
    thumbnailUrl: t.coverUrl,
    durationSec: v.sec,
    explicit: false,
    viewCount: v.views,
    publishedAt: `${v.date}T08:00:00.000Z`,
    artists: t.artists,
    trackId: t.id,
    albumId: t.album?.id ?? null,
  };
});

export function mockVideoDetail(id: string): VideoDetail | null {
  const v = MOCK_VIDEOS.find((x) => x.id === id || x.slug === id);
  if (!v) return null;
  const raw = RAW_VIDEOS.find((r) => mockId('a6', r.n) === v.id)!;
  const artistId = v.artists[0]?.id;
  return {
    ...v,
    description: raw.description,
    likeCount: Math.round(v.viewCount / 40),
    track: TRACKS.find((t) => t.id === v.trackId) ?? null,
    more: MOCK_VIDEOS.filter((x) => x.id !== v.id && x.artists[0]?.id === artistId),
  };
}

const RAW_RINGTONES = [
  { n: 1, title: 'Yomgʻir — naqarot', track: 2, sec: 30, downloads: 12_400 },
  { n: 2, title: 'Yomgʻir (intro)', track: 2, sec: 20, downloads: 3_150 },
  { n: 3, title: 'Ona — naqarot', track: 1, sec: 28, downloads: 8_720 },
  { n: 4, title: 'Malikam', track: 3, sec: 30, downloads: 5_030 },
];

export const MOCK_RINGTONES: RingtoneSummary[] = RAW_RINGTONES.map((r) => {
  const t = trackOf(r.track);
  return {
    id: mockId('a7', r.n),
    title: r.title,
    durationSec: r.sec,
    artist: t.artists[0]!,
    trackId: t.id,
    coverUrl: t.coverUrl,
    downloadCount: r.downloads,
    formats: ['m4r', 'mp3', 'ogg'],
  };
});

/** Mock limit (haqiqiysi — API `settings.ringtone_free_downloads`). */
export const MOCK_RINGTONE_LIMIT = 3;
export const MOCK_RINGTONE_PERIOD_DAYS = 30;

let adSeq = 0;
/**
 * Mock pre-roll (server `video_ad_every_n_views` ni taqlid qilmaydi — namoyish uchun har HLS klipda).
 * Media — ochiq 15 s MP4 namunasi (progressive; haqiqiy API'da imzolangan HLS master).
 */
export function mockVideoAd(): VideoAd {
  return {
    token: `mock-video-ad-${Date.now().toString(36)}-${++adSeq}`,
    creativeId: '00000000-0000-4000-9000-000000000004',
    campaignId: '00000000-0000-4000-9000-000000000010',
    format: 'video',
    placement: 'video_preroll',
    title: 'ZoʻrNavo Premium',
    body: 'Kliplarni reklamasiz koʻring',
    clickUrl: 'https://zornavo.com/premium',
    mediaUrl:
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    durationMs: 15_000,
    skippableAfterMs: 5_000,
  };
}
