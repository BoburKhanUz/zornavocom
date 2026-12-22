/**
 * Web ilovaga kerak bo'lgan qo'shimcha javob sxemalari.
 * Asosiy (Summary) sxemalar @zornavo/shared dan olinadi; bu yerdagilar API tayyor bo'lgach
 * packages/shared ga ko'chirilishi kerak (taklif etilgan kontrakt).
 */
import {
  albumSummarySchema,
  artistSummarySchema,
  trackSummarySchema,
  userMeSchema,
  AUDIO_QUALITIES,
  PLAY_SOURCES,
} from '@zornavo/shared';
import { z } from 'zod';

export const genreSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  colors: z.tuple([z.string(), z.string()]),
});
export type Genre = z.infer<typeof genreSchema>;

export const playlistSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  coverUrl: z.string().nullable(),
  owner: z.object({ id: z.string(), displayName: z.string() }),
  trackCount: z.number().int(),
  isPublic: z.boolean(),
  editorial: z.boolean(),
});
export type PlaylistSummary = z.infer<typeof playlistSummarySchema>;

export const lyricsLineSchema = z.object({ timeMs: z.number().int().nullable(), text: z.string() });
export const lyricsSchema = z.object({ synced: z.boolean(), lines: z.array(lyricsLineSchema) });
export type Lyrics = z.infer<typeof lyricsSchema>;
export type LyricsLine = z.infer<typeof lyricsLineSchema>;

export const artistDetailSchema = artistSummarySchema.extend({
  bio: z.string().nullable(),
  followers: z.number().int(),
  monthlyListeners: z.number().int(),
  following: z.boolean().optional(),
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
  related: z.array(artistSummarySchema),
});
export type ArtistDetail = z.infer<typeof artistDetailSchema>;

export const albumDetailSchema = albumSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
  label: z.string().nullable(),
  genre: genreSchema.nullable(),
  moreByArtist: z.array(albumSummarySchema),
});
export type AlbumDetail = z.infer<typeof albumDetailSchema>;

export const trackDetailSchema = trackSummarySchema.extend({
  genre: genreSchema.nullable(),
  releaseDate: z.string().nullable(),
  likeCount: z.number().int(),
  lyrics: lyricsSchema.nullable(),
  credits: z.array(
    z.object({ role: z.enum(['performer', 'lyrics', 'music', 'producer']), name: z.string() }),
  ),
  moreByArtist: z.array(trackSummarySchema),
});
export type TrackDetail = z.infer<typeof trackDetailSchema>;

export const playlistDetailSchema = playlistSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
});
export type PlaylistDetail = z.infer<typeof playlistDetailSchema>;

export const homeFeedSchema = z.object({
  premiere: z
    .object({ album: albumSummarySchema, tagline: z.string(), description: z.string() })
    .nullable(),
  trending: z.array(trackSummarySchema),
  newReleases: z.array(albumSummarySchema),
  collections: z.array(playlistSummarySchema),
  popularArtists: z.array(artistSummarySchema),
  genres: z.array(genreSchema),
});
export type HomeFeed = z.infer<typeof homeFeedSchema>;

export const genreDetailSchema = genreSchema.extend({
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
  artists: z.array(artistSummarySchema),
  playlists: z.array(playlistSummarySchema),
});
export type GenreDetail = z.infer<typeof genreDetailSchema>;

export const CHART_PERIODS = ['daily', 'weekly', 'monthly'] as const;
export type ChartPeriod = (typeof CHART_PERIODS)[number];
export const chartSchema = z.object({
  period: z.enum(CHART_PERIODS),
  updatedAt: z.string(),
  items: z.array(
    z.object({
      rank: z.number().int(),
      previousRank: z.number().int().nullable(),
      track: trackSummarySchema,
    }),
  ),
});
export type Chart = z.infer<typeof chartSchema>;

export const searchResultSchema = z.object({
  tracks: z.array(trackSummarySchema),
  artists: z.array(artistSummarySchema),
  albums: z.array(albumSummarySchema),
  playlists: z.array(playlistSummarySchema),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const streamInfoSchema = z.object({
  url: z.string(),
  type: z.enum(['hls', 'progressive']),
  quality: z.enum(AUDIO_QUALITIES),
  expiresAt: z.string().nullable(),
});
export type StreamInfo = z.infer<typeof streamInfoSchema>;

/** Kirishdan keyin: tokenlar httpOnly cookie'da, javobda faqat foydalanuvchi. */
export const authSessionSchema = z.object({
  user: userMeSchema,
  isNewUser: z.boolean().optional(),
});
export type AuthSession = z.infer<typeof authSessionSchema>;

export const otpRequestResultSchema = z.object({
  /** qayta yuborishgacha soniya */
  retryAfterSec: z.number().int(),
  expiresInSec: z.number().int(),
});
export type OtpRequestResult = z.infer<typeof otpRequestResultSchema>;

export const historyItemSchema = z.object({ playedAt: z.string(), track: trackSummarySchema });
export type HistoryItem = z.infer<typeof historyItemSchema>;

export const playEventSchema = z.object({
  trackId: z.string(),
  source: z.enum(PLAY_SOURCES),
  listenedSec: z.number().int(),
});
export type PlayEvent = z.infer<typeof playEventSchema>;
