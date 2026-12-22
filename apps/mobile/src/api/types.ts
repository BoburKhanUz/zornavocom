import { z } from 'zod';
import {
  albumSummarySchema,
  artistSummarySchema,
  trackSummarySchema,
  type AlbumSummary,
  type ArtistSummary,
  type TrackSummary,
} from '@zornavo/shared';

/**
 * Mobil ilova kutayotgan javob shakllari. Asosiy turlar @zornavo/shared dan olinadi;
 * bu yerdagi kengaytmalar (home, artist/album detali, lyrics, stream) API tayyor bo'lganda
 * packages/shared ga ko'chirilishi kerak — hozircha API agentlari bilan kelishuv taklifi.
 */

export const lyricsLineSchema = z.object({ timeMs: z.number().int().nonnegative(), text: z.string() });
export const lyricsSchema = z.object({
  synced: z.boolean(),
  lines: z.array(lyricsLineSchema),
  plain: z.string().nullable(),
});
export type Lyrics = z.infer<typeof lyricsSchema>;
export type LyricsLine = z.infer<typeof lyricsLineSchema>;

export const trackDetailSchema = trackSummarySchema.extend({
  lyrics: lyricsSchema.nullable(),
  genre: z.string().nullable(),
  releaseDate: z.string().nullable(),
});
export type TrackDetail = z.infer<typeof trackDetailSchema>;

export const artistDetailSchema = artistSummarySchema.extend({
  bio: z.string().nullable(),
  followers: z.number().int(),
  monthlyListeners: z.number().int(),
  following: z.boolean().optional(),
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
});
export type ArtistDetail = z.infer<typeof artistDetailSchema>;

export const albumDetailSchema = albumSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
  label: z.string().nullable(),
});
export type AlbumDetail = z.infer<typeof albumDetailSchema>;

export const collectionSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  coverUrl: z.string().url().nullable(),
  trackCount: z.number().int(),
});
export type Collection = z.infer<typeof collectionSchema>;

export const playlistSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  coverUrl: z.string().url().nullable(),
  ownerName: z.string(),
  isPublic: z.boolean(),
  tracks: z.array(trackSummarySchema),
});
export type Playlist = z.infer<typeof playlistSchema>;

export const premiereSchema = z.object({
  album: albumSummarySchema,
  headline: z.string(),
  description: z.string(),
});

export const homeSchema = z.object({
  premiere: premiereSchema.nullable(),
  trending: z.array(trackSummarySchema),
  newReleases: z.array(albumSummarySchema),
  collections: z.array(collectionSchema),
  popularArtists: z.array(artistSummarySchema),
});
export type Home = z.infer<typeof homeSchema>;

export const searchResultSchema = z.object({
  tracks: z.array(trackSummarySchema),
  artists: z.array(artistSummarySchema),
  albums: z.array(albumSummarySchema),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const genreSchema = z.object({ id: z.string(), name: z.string(), colors: z.tuple([z.string(), z.string()]) });
export type Genre = z.infer<typeof genreSchema>;

/** Qisqa muddatli imzolangan audio havola (cdn.zornavo.com). */
export const streamSchema = z.object({ url: z.string().url(), expiresAt: z.string() });
export type Stream = z.infer<typeof streamSchema>;

export type { AlbumSummary, ArtistSummary, TrackSummary };
