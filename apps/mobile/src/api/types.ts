/**
 * Mobil ilova javob shakllari — yagona manba `@zornavo/shared` (contracts/client.ts), web bilan bir xil.
 * Bu fayl faqat ilova ichidagi qisqa nomlarni saqlaydi.
 */
export {
  clientAlbumDetailSchema as albumDetailSchema,
  clientArtistDetailSchema as artistDetailSchema,
  clientGenreSchema as genreSchema,
  clientHomeFeedSchema as homeSchema,
  clientLyricsLineSchema as lyricsLineSchema,
  clientLyricsSchema as lyricsSchema,
  clientPlaylistDetailSchema as playlistSchema,
  clientPlaylistSummarySchema as collectionSchema,
  clientSearchResultSchema as searchResultSchema,
  clientStreamInfoSchema as streamSchema,
  clientTrackDetailSchema as trackDetailSchema,
} from '@zornavo/shared';
export type {
  AlbumSummary,
  ArtistSummary,
  TrackSummary,
  ClientAlbumDetail as AlbumDetail,
  ClientArtistDetail as ArtistDetail,
  ClientGenre as Genre,
  ClientHomeBanner as HomeBanner,
  ClientHomeBlock as HomeBlock,
  ClientHomeFeed as Home,
  ClientHomeItem as HomeItem,
  ClientLyrics as Lyrics,
  ClientLyricsLine as LyricsLine,
  ClientPlaylistDetail as Playlist,
  ClientPlaylistSummary as Collection,
  ClientSearchResult as SearchResult,
  ClientStreamInfo as Stream,
  ClientTrackDetail as TrackDetail,
} from '@zornavo/shared';
