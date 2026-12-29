/**
 * Studio mock: kliplar va ringtonlar (API'siz demo/skrinshotlar uchun). Faqat mock build'da bundle'ga kiradi.
 */
import type { StudioRingtone, StudioRingtoneSourceTrack, StudioVideo } from '@zornavo/shared';
import { LABEL } from './mock-data';

const ART = 'art-nurafshon';
const ytThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const video = (
  v: Partial<StudioVideo> & Pick<StudioVideo, 'id' | 'title' | 'status'>,
): StudioVideo => ({
  description: null,
  type: 'music_video',
  source: 'upload',
  processing: 'ready',
  processingError: null,
  publishPending: false,
  replacement: null,
  youtubeVideoId: null,
  thumbnailUrl: null,
  durationSec: 214,
  explicit: false,
  trackId: null,
  trackTitle: null,
  albumId: null,
  albumTitle: null,
  artistId: ART,
  labelId: null,
  viewCount: 0,
  releaseAt: null,
  publishedAt: null,
  moderationNote: null,
  createdAt: '2026-12-01T10:00:00Z',
  ...v,
});

export function mockSourceTracks(): StudioRingtoneSourceTrack[] {
  return [
    {
      id: 'trk-1',
      title: 'Samarqand tunlari',
      durationMs: 214_000,
      previewStartMs: 62_000,
      coverUrl: null,
      albumId: 'rel-1',
      albumTitle: 'Samarqand tunlari',
    },
    {
      id: 'trk-2',
      title: 'Bahor kuyi',
      durationMs: 188_000,
      previewStartMs: 45_000,
      coverUrl: null,
      albumId: 'rel-2',
      albumTitle: 'Bahor kuyi',
    },
    {
      id: 'trk-3',
      title: 'Registon',
      durationMs: 236_000,
      previewStartMs: null,
      coverUrl: null,
      albumId: 'rel-1',
      albumTitle: 'Samarqand tunlari',
    },
    {
      id: 'trk-4',
      title: 'Yulduzlar',
      durationMs: 201_000,
      previewStartMs: null,
      coverUrl: null,
      albumId: 'rel-1',
      albumTitle: 'Samarqand tunlari',
    },
  ];
}

export function mockVideos(): StudioVideo[] {
  return [
    video({
      id: 'vid-1',
      title: 'Samarqand tunlari (Official Video)',
      status: 'published',
      trackId: 'trk-1',
      trackTitle: 'Samarqand tunlari',
      albumId: 'rel-1',
      albumTitle: 'Samarqand tunlari',
      viewCount: 184_210,
      publishedAt: '2026-09-15T08:00:00Z',
      labelId: LABEL.id,
      artistId: ART,
    }),
    video({
      id: 'vid-2',
      title: 'Bahor kuyi — jonli ijro',
      type: 'live',
      source: 'youtube',
      youtubeVideoId: 'dQw4w9WgXcQ',
      thumbnailUrl: ytThumb('dQw4w9WgXcQ'),
      durationSec: null,
      status: 'in_review',
      trackId: 'trk-2',
      trackTitle: 'Bahor kuyi',
      createdAt: '2026-12-20T12:00:00Z',
    }),
    video({
      id: 'vid-3',
      title: 'Registon (lyric video)',
      type: 'lyric_video',
      status: 'draft',
      processing: 'processing',
      durationSec: null,
      trackId: 'trk-3',
      trackTitle: 'Registon',
      createdAt: '2026-12-22T09:30:00Z',
    }),
    video({
      id: 'vid-4',
      title: 'Ona (akustik)',
      status: 'rejected',
      moderationNote:
        'Videoda boshqa muallifning musiqasi bor. Huquqlarni tasdiqlovchi hujjat yuklang yoki boshqa versiya yuboring.',
      createdAt: '2026-12-10T16:00:00Z',
    }),
    video({
      id: 'vid-5',
      title: 'Yulduzlar (visualizer)',
      type: 'visualizer',
      status: 'draft',
      processing: 'failed',
      processingError: 'UNSUPPORTED_VIDEO_CODEC',
      durationSec: null,
      createdAt: '2026-12-21T18:00:00Z',
    }),
    video({
      id: 'vid-6',
      title: 'Oqshom (rasmiy klip)',
      status: 'scheduled',
      processing: 'processing',
      publishPending: true,
      durationSec: null,
      createdAt: '2026-12-23T08:00:00Z',
    }),
  ];
}

const ringtone = (
  r: Partial<StudioRingtone> & Pick<StudioRingtone, 'id' | 'title' | 'status'>,
): StudioRingtone => ({
  source: 'track',
  trackId: 'trk-1',
  trackTitle: 'Samarqand tunlari',
  artistId: ART,
  startMs: 62_000,
  durationMs: 30_000,
  processing: 'ready',
  formats: ['m4r', 'mp3', 'ogg'],
  previewUrl: null,
  downloadCount: 0,
  moderationNote: null,
  createdAt: '2026-12-01T10:00:00Z',
  ...r,
});

export function mockRingtones(): StudioRingtone[] {
  return [
    ringtone({
      id: 'rt-1',
      title: 'Samarqand tunlari — naqarot',
      status: 'published',
      downloadCount: 4_120,
    }),
    ringtone({
      id: 'rt-2',
      title: 'Bahor kuyi (intro)',
      status: 'in_review',
      trackId: 'trk-2',
      trackTitle: 'Bahor kuyi',
      startMs: 0,
      durationMs: 22_000,
      createdAt: '2026-12-19T11:00:00Z',
    }),
    ringtone({
      id: 'rt-3',
      title: 'Registon',
      status: 'draft',
      trackId: 'trk-3',
      trackTitle: 'Registon',
      startMs: 95_000,
      durationMs: 25_000,
      processing: 'processing',
      formats: [],
      createdAt: '2026-12-22T10:00:00Z',
    }),
    ringtone({
      id: 'rt-4',
      title: 'Xabar ovozi',
      status: 'draft',
      source: 'upload',
      trackId: null,
      trackTitle: null,
      startMs: 0,
      durationMs: 8_000,
      createdAt: '2026-12-22T11:00:00Z',
    }),
  ];
}
