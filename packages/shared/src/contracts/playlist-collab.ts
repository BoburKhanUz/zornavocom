import { z } from 'zod';
import { playlistOwnerSchema } from './listener';

/**
 * Hamkorlikdagi pleylistlar.
 *
 * - Egasi `PATCH /playlists/:id { collaborative: true }` bilan yoqadi — taklif tokeni yaratiladi.
 * - Taklif havolasi: `/playlist/:id?collab=<inviteToken>` (web) / `zornavo://playlist/:id?collab=<inviteToken>` (mobil).
 *   Havolani ochgan foydalanuvchi pleylistni ko'ra oladi (`GET /playlists/:id?token=<inviteToken>`) va
 *   `POST /playlists/:id/collaborators/join { token }` bilan hamkor bo'ladi.
 * - Hamkor: treklarni qo'shadi, olib tashlaydi, tartiblaydi. Nomi/tavsifi/muqovasi/ko'rinishi/o'chirish — faqat egasi.
 * - `DELETE /playlists/:id/collaborators/:userId` — egasi istalgan hamkorni chiqaradi; hamkor o'zini (pleylistdan chiqish).
 * - `POST /playlists/:id/collaborators/invite-token` — egasi taklif havolasini yangilaydi (eskisi ishlamay qoladi).
 */

/** Taklif tokeni (base64url, 22 belgi). */
export const collabInviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,32}$/);

export const playlistCollaboratorSchema = z.object({
  user: playlistOwnerSchema,
  addedAt: z.string().datetime({ offset: true }),
});
export type PlaylistCollaborator = z.infer<typeof playlistCollaboratorSchema>;

/** `GET /playlists/:id/collaborators` — egasi va hamkorlarga. */
export const playlistCollaboratorsSchema = z.object({
  playlistId: z.string().uuid(),
  collaborative: z.boolean(),
  owner: playlistOwnerSchema.nullable(),
  items: z.array(playlistCollaboratorSchema),
  /** Faqat egasiga (hamkorlik yoqilgan bo'lsa). */
  inviteToken: collabInviteTokenSchema.nullable(),
  /** `playlist_max_collaborators` sozlamasi. */
  maxCollaborators: z.number().int(),
});
export type PlaylistCollaborators = z.infer<typeof playlistCollaboratorsSchema>;

export const joinPlaylistSchema = z.object({ token: collabInviteTokenSchema });
export type JoinPlaylist = z.infer<typeof joinPlaylistSchema>;

export const collabInviteSchema = z.object({ inviteToken: collabInviteTokenSchema });
export type CollabInvite = z.infer<typeof collabInviteSchema>;

export const PLAYLIST_COLLAB_ERRORS = [
  /** Hamkorlik yoqilmagan yoki token noto'g'ri. */
  'COLLAB_INVITE_INVALID',
  /** Hamkorlar soni chegarasiga yetdi (details.max). */
  'COLLAB_LIMIT',
  /** Egasi o'z pleylistiga hamkor sifatida qo'shila olmaydi. */
  'COLLAB_OWNER',
] as const;
