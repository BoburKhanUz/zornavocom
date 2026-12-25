/**
 * Ijtimoiy qatlam va kashfiyot (tinglovchi klientlari: web + mobil).
 *
 * - Ommaviy foydalanuvchi profili va foydalanuvchiga obuna (`/users/:id`, `/me/following/users*`).
 * - Klient endpoint yo'llari: izohlar, tavsiyalar, radio, kayfiyatlar, albom saqlash, pleylist obunasi,
 *   ulashish (qisqa havola) va havola orqali ulashilgan pleylist. Javob sxemalari `listener.ts` / `discovery.ts` da.
 */
import { z } from 'zod';
import { paginated, trackSummarySchema } from '../schemas';
import { clientGenreSchema, clientPlaylistSummarySchema } from './client';

const uuid = z.string().uuid();
const e = encodeURIComponent;

// ---------- Ommaviy profil ----------

/** Ro'yxatlar uchun qisqa ko'rinish (obunachilar / obunalar). */
export const publicUserSummarySchema = z.object({
  id: uuid,
  displayName: z.string(),
  avatarUrl: z.string().url().nullable(),
  /** Ommaviy `@username` (o'rnatilmagan bo'lsa null; eski klient/mocklar uchun ixtiyoriy). Profil manzili — `/u/<username>`. */
  username: z.string().nullable().optional(),
});
export type PublicUserSummary = z.infer<typeof publicUserSummarySchema>;

/** `GET /users/:id` — ommaviy profil (telefon/email/rol kabi shaxsiy ma'lumotlar hech qachon qaytarilmaydi). */
export const publicUserProfileSchema = publicUserSummarySchema.extend({
  followerCount: z.number().int().nonnegative(),
  followingCount: z.number().int().nonnegative(),
  /** Faqat `public` ko'rinishdagi foydalanuvchi pleylistlari soni. */
  publicPlaylistCount: z.number().int().nonnegative(),
  /** Joriy foydalanuvchi shu profilga obuna bo'lganmi (mehmon uchun doim false). */
  isFollowing: z.boolean(),
  /** Joriy foydalanuvchining o'z profili (obuna tugmasi ko'rsatilmaydi). */
  isSelf: z.boolean(),
  /** Ro'yxatdan o'tgan oy (`YYYY-MM`) — aniq sana oshkor qilinmaydi. */
  memberSince: z.string().regex(/^\d{4}-\d{2}$/),
});
export type PublicUserProfile = z.infer<typeof publicUserProfileSchema>;

export const pagedPublicUsersSchema = paginated(publicUserSummarySchema);
export type PagedPublicUsers = z.infer<typeof pagedPublicUsersSchema>;

// ---------- Kayfiyatlar (klient ko'rinishi) ----------

/** `GET /moods/:id` (API `moodDetailSchema`) — klient janr kartochkasi bilan bir xil shakl + treklar va to'plamlar. */
export const clientMoodDetailSchema = clientGenreSchema.extend({
  tracks: z.array(trackSummarySchema).default([]),
  playlists: z.array(clientPlaylistSummarySchema).default([]),
});
export type ClientMoodDetail = z.infer<typeof clientMoodDetailSchema>;

/** `GET /s/:code` — qisqa havola nishoni. */
export type ShortLinkTarget = {
  targetType: 'track' | 'album' | 'playlist' | 'artist';
  targetId: string;
  path: string;
  url: string;
};

// ---------- Klient endpoint yo'llari ----------

export const SOCIAL_ENDPOINTS = {
  // Izohlar
  trackComments: (trackId: string, cursor?: string | null) =>
    `/tracks/${e(trackId)}/comments${cursor ? `?cursor=${e(cursor)}` : ''}`,
  commentReplies: (commentId: string, cursor?: string | null) =>
    `/comments/${e(commentId)}/replies${cursor ? `?cursor=${e(cursor)}` : ''}`,
  comment: (commentId: string) => `/comments/${e(commentId)}`,
  commentLike: (commentId: string) => `/comments/${e(commentId)}/like`,
  commentReport: (commentId: string) => `/comments/${e(commentId)}/report`,
  // Tavsiyalar va radio
  recommendations: '/me/recommendations',
  discoverWeekly: '/me/discover-weekly',
  radio: '/radio',
  radioNext: (sessionId: string, limit = 20) => `/radio/${e(sessionId)}/next?limit=${limit}`,
  // Kayfiyatlar
  moods: '/moods',
  mood: (id: string) => `/moods/${e(id)}`,
  // Kutubxona: albom saqlash, pleylist obunasi
  savedAlbum: (albumId: string) => `/me/albums/${e(albumId)}`,
  followedPlaylists: '/me/following/playlists',
  followedPlaylist: (playlistId: string) => `/me/following/playlists/${e(playlistId)}`,
  // Pleylist ulashish (havola tokeni)
  playlistShareToken: (playlistId: string) => `/playlists/${e(playlistId)}/share-token`,
  sharedPlaylist: (token: string) => `/playlists/shared/${e(token)}`,
  // Foydalanuvchilar
  user: (userId: string) => `/users/${e(userId)}`,
  userPlaylists: (userId: string) => `/users/${e(userId)}/playlists`,
  followedUsers: '/me/following/users',
  followedUser: (userId: string) => `/me/following/users/${e(userId)}`,
  // Ulashish
  shares: '/shares',
  shortLink: (code: string) => `/s/${e(code)}`,
} as const;

/** Havola orqali ulashish tokeni (API `randomBytes(...).toString('base64url')`). */
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
/** Qisqa havola kodi (`/s/<code>`). */
export const SHORT_CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;
