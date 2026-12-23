import type {
  AcceptedResult,
  AppleLogin,
  EmailVerifyResult,
  IdentityInfo,
  RevokeSessionsResult,
  SessionInfo,
  StepUpRequest,
  AlbumSummary,
  ArtistSummary,
  EmailLogin,
  EmailRegister,
  LegalAccept,
  LegalAcceptanceStatus,
  LegalDocument,
  LegalSlug,
  LegalUpdate,
  NotificationPreferenceItem,
  NotificationView,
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

/** `PATCH /playlists/:id` (faqat egasi). */
export interface PlaylistPatch {
  title?: string;
  description?: string | null;
  visibility?: 'public' | 'unlisted' | 'private';
}

/** Rasm yuklash maqsadi (`POST /media/uploads` usage). */
export type ImageUsage = 'avatar' | 'playlist_cover';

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
    /**
     * Ro'yxatdan o'tish: API doim `202 {status:'accepted'}` qaytaradi va emailga tasdiqlash havolasi yuboradi.
     * Kirish havola ochilgandan keyin (`EMAIL_NOT_VERIFIED` bo'lsa UI "pochtani tekshiring" ko'rsatadi).
     */
    emailRegister(input: EmailRegister & CaptchaInput): Promise<AcceptedResult>;
    verifyEmail(token: string): Promise<EmailVerifyResult>;
    resendVerification(input: { email: string } & CaptchaInput): Promise<AcceptedResult>;
    forgotPassword(input: { email: string } & CaptchaInput): Promise<AcceptedResult>;
    resetPassword(input: { token: string; password: string }): Promise<void>;
    changePassword(input: { currentPassword: string; newPassword: string }): Promise<RevokeSessionsResult>;
    requestEmailChange(newEmail: string): Promise<AcceptedResult>;
    confirmEmailChange(token: string): Promise<EmailVerifyResult>;
    stepUp(input: StepUpRequest): Promise<{ reauthenticatedAt: string }>;
    /** 2FA: TOTP (6 raqam) yoki tiklash kodi bilan joriy sessiyani tasdiqlash (`POST /auth/mfa/verify`). */
    verifyMfa(code: string): Promise<AuthSession>;
    google(input: { idToken: string }): Promise<AuthSession>;
    apple(input: AppleLogin): Promise<AuthSession>;
    telegram(input: TelegramLogin): Promise<AuthSession>;
    refresh(): Promise<void>;
    logout(): Promise<void>;
    /** Hamma qurilmalardan chiqish (joriy sessiya ham). */
    logoutAll(): Promise<RevokeSessionsResult>;
    sessions(): Promise<SessionInfo[]>;
    revokeSession(id: string): Promise<void>;
    revokeOtherSessions(): Promise<RevokeSessionsResult>;
    identities(): Promise<IdentityInfo[]>;
  };
  me(): Promise<UserMe>;
  updateMe(patch: UserPatch): Promise<UserMe>;
  /** Rasmni yuklaydi (imzolangan PUT + `/complete`) va `assetId` qaytaradi. */
  uploadImage(file: Blob, usage: ImageUsage, filename: string): Promise<string>;
  /** `PUT /me/avatar` (assetId) yoki `DELETE /me/avatar` (null). */
  setAvatar(assetId: string | null): Promise<UserMe>;
  /** Maxfiy havola orqali pleylist (`GET /playlists/shared/:token`). */
  sharedPlaylist(token: string): Promise<PlaylistDetail>;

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
    updatePlaylist(playlistId: string, patch: PlaylistPatch): Promise<PlaylistSummary>;
    setPlaylistCover(playlistId: string, assetId: string | null): Promise<PlaylistSummary>;
    /** Yangi maxfiy havola (eskisi ishlamay qoladi). */
    rotatePlaylistShareLink(playlistId: string): Promise<PlaylistSummary>;
    followedArtists(): Promise<ArtistSummary[]>;
    followArtist(id: string): Promise<void>;
    unfollowArtist(id: string): Promise<void>;
    savedAlbums(): Promise<AlbumSummary[]>;
    history(): Promise<HistoryItem[]>;
    recordPlay(event: PlayEvent): Promise<void>;
  };
  /** Ilova ichidagi bildirishnomalar (`/me/notifications*`, `/me/notification-preferences`). */
  notifications: {
    /** Keyset sahifalash: `nextCursor` null bo'lsa — oxiri. */
    list(opts?: { cursor?: string | null; limit?: number; unreadOnly?: boolean }): Promise<{
      items: NotificationView[];
      nextCursor: string | null;
    }>;
    unreadCount(): Promise<number>;
    markRead(ids: string[]): Promise<{ unread: number }>;
    markAllRead(): Promise<{ unread: number }>;
    remove(id: string): Promise<void>;
    preferences(): Promise<NotificationPreferenceItem[]>;
    updatePreferences(items: NotificationPreferenceItem[]): Promise<NotificationPreferenceItem[]>;
  };
  /** Huquqiy hujjatlar (versiyalangan manba — API `/legal/*`). */
  legal: {
    document(slug: LegalSlug, locale: Locale): Promise<LegalDocument>;
    updates(locale: Locale): Promise<LegalUpdate[]>;
    acceptance(): Promise<LegalAcceptanceStatus>;
    accept(codes?: LegalAccept['codes']): Promise<LegalAcceptanceStatus>;
  };
}
