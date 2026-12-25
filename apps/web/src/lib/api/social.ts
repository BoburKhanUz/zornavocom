import {
  SOCIAL_ENDPOINTS as EP,
  clientGenreSchema,
  clientListOf,
  clientMoodDetailSchema,
  clientPlaylistDetailSchema,
  clientPlaylistSummarySchema,
  pagedCommentsSchema,
  publicUserProfileSchema,
  publicUserSummarySchema,
  radioBatchSchema,
  recommendationsSchema,
  shareLinkSchema,
  shortLinkResolveSchema,
  toggleResultSchema,
  commentSchema,
  type ClientGenre,
  type ClientMoodDetail,
  type ClientPlaylistDetail,
  type ClientPlaylistSummary,
  type CommentView,
  type CreateComment,
  type PublicUserProfile,
  type PublicUserSummary,
  type RadioBatch,
  type RadioSeedType,
  type Recommendations,
  type ReportInput,
  type ShareChannel,
  type ShareLink,
  type ShareableType,
  type ShortLinkTarget,
  type ToggleResult,
} from '@zornavo/shared';
import type { ZodType } from 'zod';

export interface CommentPage {
  items: CommentView[];
  nextCursor: string | null;
}

/**
 * Ijtimoiy qatlam va kashfiyot: izohlar, tavsiyalar, radio, kayfiyatlar, albom saqlash, pleylist/foydalanuvchi
 * obunalari, ommaviy profil, ulashish. HTTP va mock amalga oshirishlar bir xil interfeysga ega.
 */
export interface SocialApi {
  comments: {
    list(trackId: string, cursor?: string | null): Promise<CommentPage>;
    replies(commentId: string, cursor?: string | null): Promise<CommentPage>;
    create(trackId: string, input: CreateComment): Promise<CommentView>;
    remove(commentId: string): Promise<void>;
    like(commentId: string, on: boolean): Promise<ToggleResult>;
    report(commentId: string, input: ReportInput): Promise<void>;
  };
  recommendations(): Promise<Recommendations>;
  discoverWeekly(): Promise<ClientPlaylistDetail>;
  startRadio(seedType: RadioSeedType, seedId: string): Promise<RadioBatch>;
  radioNext(sessionId: string): Promise<RadioBatch>;
  moods(): Promise<ClientGenre[]>;
  mood(id: string): Promise<ClientMoodDetail>;
  saveAlbum(albumId: string, on: boolean): Promise<void>;
  followPlaylist(playlistId: string, on: boolean): Promise<void>;
  sharedPlaylist(token: string): Promise<ClientPlaylistDetail>;
  rotateShareToken(playlistId: string): Promise<ClientPlaylistSummary>;
  user(userId: string): Promise<PublicUserProfile>;
  userPlaylists(userId: string): Promise<ClientPlaylistSummary[]>;
  followUser(userId: string, on: boolean): Promise<ToggleResult>;
  followedUsers(): Promise<PublicUserSummary[]>;
  createShare(type: ShareableType, id: string, channel: ShareChannel): Promise<ShareLink>;
  resolveShortLink(code: string): Promise<ShortLinkTarget>;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
/** `createHttpApi` ichidagi `request` (refresh, CSRF, xato shakli, Zod tekshiruvi). */
export type HttpRequest = <T = void>(
  path: string,
  opts?: { method?: Method; body?: unknown; schema?: ZodType<T>; noRefresh?: boolean },
) => Promise<T>;

export function createHttpSocialApi(request: HttpRequest): SocialApi {
  const toggle = (path: string, on: boolean) =>
    request(path, { method: on ? 'PUT' : 'DELETE', schema: toggleResultSchema });
  return {
    comments: {
      list: (trackId, cursor) =>
        request(EP.trackComments(trackId, cursor), { schema: pagedCommentsSchema }),
      replies: (commentId, cursor) =>
        request(EP.commentReplies(commentId, cursor), { schema: pagedCommentsSchema }),
      create: (trackId, body) =>
        request(EP.trackComments(trackId), { method: 'POST', body, schema: commentSchema }),
      remove: (commentId) => request(EP.comment(commentId), { method: 'DELETE' }),
      like: (commentId, on) => toggle(EP.commentLike(commentId), on),
      report: async (commentId, body) => {
        await request(EP.commentReport(commentId), { method: 'POST', body });
      },
    },
    recommendations: () => request(EP.recommendations, { schema: recommendationsSchema }),
    discoverWeekly: () => request(EP.discoverWeekly, { schema: clientPlaylistDetailSchema }),
    startRadio: (seedType, seedId) =>
      request(EP.radio, {
        method: 'POST',
        body: { seedType, seedId, limit: 20 },
        schema: radioBatchSchema,
      }),
    radioNext: (sessionId) => request(EP.radioNext(sessionId), { schema: radioBatchSchema }),
    moods: () => request(EP.moods, { schema: clientListOf(clientGenreSchema) }),
    mood: (id) => request(EP.mood(id), { schema: clientMoodDetailSchema }),
    saveAlbum: async (albumId, on) => {
      await toggle(EP.savedAlbum(albumId), on);
    },
    followPlaylist: async (playlistId, on) => {
      await toggle(EP.followedPlaylist(playlistId), on);
    },
    sharedPlaylist: (token) =>
      request(EP.sharedPlaylist(token), { schema: clientPlaylistDetailSchema }),
    rotateShareToken: (playlistId) =>
      request(EP.playlistShareToken(playlistId), {
        method: 'POST',
        body: {},
        schema: clientPlaylistSummarySchema,
      }),
    user: (userId) => request(EP.user(userId), { schema: publicUserProfileSchema }),
    userPlaylists: (userId) =>
      request(EP.userPlaylists(userId), { schema: clientListOf(clientPlaylistSummarySchema) }),
    followUser: (userId, on) => toggle(EP.followedUser(userId), on),
    followedUsers: () =>
      request(EP.followedUsers, { schema: clientListOf(publicUserSummarySchema) }),
    createShare: (targetType, targetId, channel) =>
      request(EP.shares, {
        method: 'POST',
        body: { targetType, targetId, channel },
        schema: shareLinkSchema,
      }),
    resolveShortLink: (code) =>
      request(EP.shortLink(code), { schema: shortLinkResolveSchema, noRefresh: true }),
  };
}
