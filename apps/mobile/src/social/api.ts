import {
  SOCIAL_ENDPOINTS as EP,
  clientGenreSchema,
  clientListOf,
  clientMoodDetailSchema,
  clientPlaylistDetailSchema,
  clientPlaylistSummarySchema,
  commentSchema,
  pagedCommentsSchema,
  publicUserProfileSchema,
  publicUserSummarySchema,
  radioBatchSchema,
  recommendationsSchema,
  shareLinkSchema,
  shortLinkResolveSchema,
  albumSummarySchema,
  toggleResultSchema,
  type CreateComment,
  type ReportInput,
  type ShareChannel,
  type RadioSeedType,
  type ShareableType,
} from '@zornavo/shared';
import { z } from 'zod';
import { client } from '@/api';

const ok = z.unknown();
const toggle = (path: string, on: boolean) =>
  on
    ? client.request('PUT', path, { auth: 'required', schema: toggleResultSchema })
    : client.del(path, { auth: 'required', schema: toggleResultSchema });

/** Ijtimoiy qatlam va kashfiyot endpointlari (`SOCIAL_ENDPOINTS`, web bilan bir xil). */
export const socialApi = {
  comments: {
    list: (trackId: string, cursor?: string | null) =>
      client.get(EP.trackComments(trackId, cursor), {
        auth: 'optional',
        schema: pagedCommentsSchema,
      }),
    replies: (commentId: string, cursor?: string | null) =>
      client.get(EP.commentReplies(commentId, cursor), {
        auth: 'optional',
        schema: pagedCommentsSchema,
      }),
    create: (trackId: string, body: CreateComment) =>
      client.post(EP.trackComments(trackId), body, { auth: 'required', schema: commentSchema }),
    remove: (commentId: string) =>
      client.del(EP.comment(commentId), { auth: 'required', schema: ok }),
    like: (commentId: string, on: boolean) => toggle(EP.commentLike(commentId), on),
    report: (commentId: string, body: ReportInput) =>
      client.post(EP.commentReport(commentId), body, { auth: 'required', schema: ok }),
  },
  recommendations: () =>
    client.get(EP.recommendations, { auth: 'required', schema: recommendationsSchema }),
  discoverWeekly: () =>
    client.get(EP.discoverWeekly, { auth: 'required', schema: clientPlaylistDetailSchema }),
  startRadio: (seedType: RadioSeedType, seedId: string) =>
    client.post(
      EP.radio,
      { seedType, seedId, limit: 20 },
      { auth: 'required', schema: radioBatchSchema },
    ),
  radioNext: (sessionId: string) =>
    client.get(EP.radioNext(sessionId), { auth: 'required', schema: radioBatchSchema }),
  moods: () => client.get(EP.moods, { auth: 'optional', schema: clientListOf(clientGenreSchema) }),
  mood: (id: string) =>
    client.get(EP.mood(id), { auth: 'optional', schema: clientMoodDetailSchema }),
  savedAlbums: () =>
    client.get('/me/albums', { auth: 'required', schema: clientListOf(albumSummarySchema) }),
  saveAlbum: (albumId: string, on: boolean) => toggle(EP.savedAlbum(albumId), on),
  followedPlaylists: () =>
    client.get(EP.followedPlaylists, {
      auth: 'required',
      schema: clientListOf(clientPlaylistSummarySchema),
    }),
  followPlaylist: (playlistId: string, on: boolean) => toggle(EP.followedPlaylist(playlistId), on),
  playlist: (id: string) =>
    client.get(`/playlists/${encodeURIComponent(id)}`, {
      auth: 'optional',
      schema: clientPlaylistDetailSchema,
    }),
  sharedPlaylist: (token: string) =>
    client.get(EP.sharedPlaylist(token), { auth: 'optional', schema: clientPlaylistDetailSchema }),
  user: (userId: string) =>
    client.get(EP.user(userId), { auth: 'optional', schema: publicUserProfileSchema }),
  userPlaylists: (userId: string) =>
    client.get(EP.userPlaylists(userId), {
      auth: 'optional',
      schema: clientListOf(clientPlaylistSummarySchema),
    }),
  followUser: (userId: string, on: boolean) => toggle(EP.followedUser(userId), on),
  followedUsers: () =>
    client.get(EP.followedUsers, {
      auth: 'required',
      schema: clientListOf(publicUserSummarySchema),
    }),
  createShare: (targetType: ShareableType, targetId: string, channel: ShareChannel) =>
    client.post(
      EP.shares,
      { targetType, targetId, channel },
      { auth: 'required', schema: shareLinkSchema },
    ),
  resolveShortLink: (code: string) =>
    client.get(EP.shortLink(code), { auth: 'none', schema: shortLinkResolveSchema }),
};
