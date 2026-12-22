import type {
  AlbumSummary,
  ArtistSummary,
  EmailLogin,
  EmailRegister,
  Locale,
  TelegramLogin,
  TrackSummary,
  UserMe,
} from '@zornavo/shared';
import type {
  AlbumDetail,
  ArtistDetail,
  AuthSession,
  Chart,
  ChartPeriod,
  Genre,
  GenreDetail,
  HistoryItem,
  HomeFeed,
  OtpRequestResult,
  PlayEvent,
  PlaylistDetail,
  PlaylistSummary,
  SearchResult,
  StreamInfo,
  TrackDetail,
} from './schemas';

/** Cloudflare Turnstile tokeni (API so'raganda yuboriladi). */
export interface CaptchaInput {
  captchaToken?: string;
}

export interface UserPatch {
  displayName?: string;
  locale?: Locale;
  hideExplicit?: boolean;
}

/**
 * Zornavo API klienti. Haqiqiy (HTTP) va mock amalga oshirishlar bir xil interfeysga ega,
 * shuning uchun ilova kodi qaysi biri ishlayotganini bilmaydi.
 */
export interface ZornavoApi {
  readonly mode: 'http' | 'mock';
  auth: {
    requestPhoneOtp(input: { phone: string } & CaptchaInput): Promise<OtpRequestResult>;
    verifyPhoneOtp(input: {
      phone: string;
      code: string;
      displayName?: string;
    }): Promise<AuthSession>;
    emailLogin(input: EmailLogin & CaptchaInput): Promise<AuthSession>;
    emailRegister(input: EmailRegister & CaptchaInput): Promise<AuthSession>;
    google(input: { idToken: string }): Promise<AuthSession>;
    telegram(input: TelegramLogin): Promise<AuthSession>;
    refresh(): Promise<void>;
    logout(): Promise<void>;
  };
  me(): Promise<UserMe>;
  updateMe(patch: UserPatch): Promise<UserMe>;

  home(): Promise<HomeFeed>;
  track(id: string): Promise<TrackDetail>;
  artist(id: string): Promise<ArtistDetail>;
  album(id: string): Promise<AlbumDetail>;
  playlist(id: string): Promise<PlaylistDetail>;
  genres(): Promise<Genre[]>;
  genre(id: string): Promise<GenreDetail>;
  chart(period: ChartPeriod): Promise<Chart>;
  search(query: string, opts?: { limit?: number }): Promise<SearchResult>;
  stream(trackId: string): Promise<StreamInfo>;

  library: {
    likedTracks(): Promise<TrackSummary[]>;
    likeTrack(id: string): Promise<void>;
    unlikeTrack(id: string): Promise<void>;
    playlists(): Promise<PlaylistSummary[]>;
    createPlaylist(input: { title: string; isPublic?: boolean }): Promise<PlaylistSummary>;
    deletePlaylist(id: string): Promise<void>;
    addToPlaylist(playlistId: string, trackIds: string[]): Promise<void>;
    removeFromPlaylist(playlistId: string, trackId: string): Promise<void>;
    reorderPlaylist(playlistId: string, trackIds: string[]): Promise<void>;
    followedArtists(): Promise<ArtistSummary[]>;
    followArtist(id: string): Promise<void>;
    unfollowArtist(id: string): Promise<void>;
    savedAlbums(): Promise<AlbumSummary[]>;
    history(): Promise<HistoryItem[]>;
    recordPlay(event: PlayEvent): Promise<void>;
  };
}
