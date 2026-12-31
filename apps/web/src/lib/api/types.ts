import type {
  AcceptedResult,
  AudioQuality,
  PlayerEntitlements,
  AppleLogin,
  ClientPlayIngestResult,
  ClientPublicSettings,
  ClientQueuedPlay,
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
  TelegramBotStartResult,
  TelegramBotVerify,
  TelegramLinkResult,
  TelegramLogin,
  TelegramStatus,
  TrackSummary,
  UserMe,
  RingtoneDownload,
  RingtoneFormat,
  RingtoneQuota,
  RingtoneSummary,
  VideoDetail,
  VideoList,
  VideoPlayback,
  VideoSummary,
  VideoViewResult,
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
import type { SocialApi } from './social';
import type { OqimApi } from './oqim';
import type { UsernamesApi } from './usernames';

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
  /** Afzal audio sifati (`users.preferences`); server tarif chegarasida qo'llaydi. */
  audioQuality?: AudioQuality | 'auto';
  /** Erta tinglash qo'llab-quvvatlovchi nishonlarini ommaviy profilda ko'rsatish (`users.preferences`). */
  showSupporterBadges?: boolean;
  /** Shaxsiy tavsiyalar; `false` — server tarix, layk va obunalardan foydalanmaydi. */
  personalizedRecommendations?: boolean;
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
    changePassword(input: {
      currentPassword: string;
      newPassword: string;
    }): Promise<RevokeSessionsResult>;
    requestEmailChange(newEmail: string): Promise<AcceptedResult>;
    confirmEmailChange(token: string): Promise<EmailVerifyResult>;
    stepUp(input: StepUpRequest): Promise<{ reauthenticatedAt: string }>;
    /** 2FA: TOTP (6 raqam) yoki tiklash kodi bilan joriy sessiyani tasdiqlash (`POST /auth/mfa/verify`). */
    verifyMfa(code: string): Promise<AuthSession>;
    google(input: { idToken: string }): Promise<AuthSession>;
    apple(input: AppleLogin): Promise<AuthSession>;
    telegram(input: TelegramLogin): Promise<AuthSession>;
    /** Telegram bot orqali kirish: havola + maxfiy so'rov ID, keyin botdan kelgan kod. */
    telegramBotStart(): Promise<TelegramBotStartResult>;
    telegramBotVerify(input: TelegramBotVerify): Promise<AuthSession>;
    refresh(): Promise<void>;
    logout(): Promise<void>;
    /** Hamma qurilmalardan chiqish (joriy sessiya ham). */
    logoutAll(): Promise<RevokeSessionsResult>;
    sessions(): Promise<SessionInfo[]>;
    revokeSession(id: string): Promise<void>;
    revokeOtherSessions(): Promise<RevokeSessionsResult>;
    identities(): Promise<IdentityInfo[]>;
    /** Step-up uchun SMS kod (akkauntdagi telefon raqamiga). */
    requestStepUpSms(): Promise<OtpRequestResult>;
    /** Kirish usullarini bog'lash/uzish (step-up talab qilinadi; javob — yangilangan ro'yxat). */
    linkPhoneRequest(phone: string): Promise<OtpRequestResult>;
    linkPhoneVerify(input: { phone: string; code: string }): Promise<IdentityInfo[]>;
    linkEmail(input: { email: string; password: string }): Promise<IdentityInfo[]>;
    linkGoogle(input: { idToken: string }): Promise<IdentityInfo[]>;
    linkApple(input: AppleLogin): Promise<IdentityInfo[]>;
    linkTelegram(input: TelegramLogin): Promise<IdentityInfo[]>;
    unlinkIdentity(id: string): Promise<IdentityInfo[]>;
  };
  me(): Promise<UserMe>;
  updateMe(patch: UserPatch): Promise<UserMe>;
  /** Rasmni yuklaydi (imzolangan PUT + `/complete`) va `assetId` qaytaradi. */
  uploadImage(file: Blob, usage: ImageUsage, filename: string): Promise<string>;
  /** `PUT /me/avatar` (assetId) yoki `DELETE /me/avatar` (null). */
  setAvatar(assetId: string | null): Promise<UserMe>;
  /** Maxfiy havola orqali pleylist (`GET /playlists/shared/:token`). */

  home(): Promise<HomeFeed>;
  track(id: string): Promise<TrackDetail>;
  artist(id: string): Promise<ArtistDetail>;
  album(id: string): Promise<AlbumDetail>;
  playlist(id: string): Promise<PlaylistDetail>;
  genres(): Promise<Genre[]>;
  genre(id: string): Promise<GenreDetail>;
  chart(period: ChartPeriod): Promise<Chart>;
  search(query: string, opts?: { limit?: number }): Promise<SearchResult>;
  /** Ijro huquqlari (maksimal sifat va h.k.) — `GET /player/entitlements`. */
  entitlements(): Promise<PlayerEntitlements>;
  /** `skip: true` → `?skip=1` (bepul tarif skip limiti; oshsa `429 SKIP_LIMIT_REACHED`). */
  stream(trackId: string, opts?: { skip?: boolean }): Promise<StreamInfo>;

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
    followedArtists(): Promise<ArtistSummary[]>;
    followArtist(id: string): Promise<void>;
    unfollowArtist(id: string): Promise<void>;
    savedAlbums(): Promise<AlbumSummary[]>;
    history(): Promise<HistoryItem[]>;
    recordPlay(event: PlayEvent): Promise<void>;
  };
  /** Tinglovchi: tinglash hodisalari paketi, tarixni tozalash, bayroqlar, ochiq sozlamalar. */
  listener: {
    recordPlays(events: ClientQueuedPlay[]): Promise<ClientPlayIngestResult>;
    clearHistory(): Promise<void>;
    flags(query: { locale?: string; deviceId?: string }): Promise<Record<string, boolean>>;
    publicSettings(): Promise<ClientPublicSettings>;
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
    telegram(): Promise<TelegramStatus>;
    telegramLink(): Promise<TelegramLinkResult>;
    telegramUnlink(): Promise<TelegramStatus>;
    updatePreferences(items: NotificationPreferenceItem[]): Promise<NotificationPreferenceItem[]>;
  };
  /** Ijtimoiy qatlam va kashfiyot (izohlar, tavsiyalar, radio, profil, obunalar, ulashish). */
  social: SocialApi;
  /** Shaxsiy cheksiz oqim (bosh sahifadagi markaziy tugma) va "yoqmadi" ro'yxati. */
  oqim: OqimApi;
  /** Ommaviy `@username` (`/me/username*`, `/users/by-username/:username`). */
  usernames: UsernamesApi;
  /** Kliplar (`/videos*`): ro'yxat va sahifa ochiq, ijro va ko'rish hisobi — faqat kirganlar uchun. */
  videos: {
    list(opts?: { limit?: number; offset?: number }): Promise<VideoList>;
    get(idOrSlug: string): Promise<VideoDetail>;
    forTrack(trackId: string): Promise<VideoSummary[]>;
    forArtist(artistId: string): Promise<VideoSummary[]>;
    play(id: string): Promise<VideoPlayback>;
    reportView(id: string, watchedSec: number): Promise<VideoViewResult>;
  };
  /** Ringtonlar: ro'yxat ochiq, yuklab olish — kirganlar uchun, bepul limit `settings` dan (Premium — cheksiz). */
  ringtones: {
    forTrack(trackId: string): Promise<RingtoneSummary[]>;
    forArtist(artistId: string): Promise<RingtoneSummary[]>;
    quota(): Promise<RingtoneQuota>;
    download(id: string, format: RingtoneFormat): Promise<RingtoneDownload>;
  };
  /** Huquqiy hujjatlar (versiyalangan manba — API `/legal/*`). */
  legal: {
    document(slug: LegalSlug, locale: Locale): Promise<LegalDocument>;
    updates(locale: Locale): Promise<LegalUpdate[]>;
    acceptance(): Promise<LegalAcceptanceStatus>;
    accept(codes?: LegalAccept['codes']): Promise<LegalAcceptanceStatus>;
  };
}
