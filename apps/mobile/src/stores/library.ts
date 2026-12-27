import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { api, client } from '@/api';
import { listenerApi } from '@/api/listener';
import { kvStorage } from '@/lib/kvStorage';
import { logger } from '@/lib/logger';

import {
  moveItem,
  syncPlaylists,
  type PendingPlaylistDelete,
  type SyncPlaylist,
} from '@/features/playlistSync';

/** Qurilmadagi pleylist; kirgan foydalanuvchida server bilan sinxronlanadi (`remoteId`). */
export type LocalPlaylist = SyncPlaylist;

interface LibraryState {
  likedIds: string[];
  likedTracks: Record<string, TrackSummary>;
  followedArtistIds: string[];
  history: TrackSummary[];
  playlists: LocalPlaylist[];
  trackCache: Record<string, TrackSummary>;
  hydrateLikes(): Promise<void>;
  /** Obunalar serverdan (qayta o'rnatish / boshqa qurilmadan keyin ham to'g'ri holat). */
  hydrateFollows(): Promise<void>;
  /** Tinglash tarixi serverdan (`GET /me/history`); hali yuborilmagan mahalliy yozuvlar tepada qoladi. */
  hydrateHistory(): Promise<void>;
  /** Server + qurilma tarixini tozalash. @returns server muvaffaqiyatli tozaladimi. */
  clearServerHistory(): Promise<boolean>;
  isLiked(id: string): boolean;
  /** Optimistik: UI darhol yangilanadi, xato bo'lsa qaytariladi. */
  toggleLike(track: TrackSummary): Promise<boolean>;
  toggleFollow(artistId: string): Promise<boolean>;
  pushHistory(track: TrackSummary): void;
  /** Trek ma'lumotini keshga yozadi (offline ro'yxatlar uchun). */
  pushTrackCache(track: TrackSummary): void;
  clearHistory(): void;
  createPlaylist(title: string): LocalPlaylist;
  addToPlaylist(playlistId: string, track: TrackSummary): void;
  removeFromPlaylist(playlistId: string, trackId: string): void;
  /** Bekor qilish (undo): trekni avvalgi o'rniga qaytaradi. */
  insertIntoPlaylist(playlistId: string, trackId: string, index: number): void;
  movePlaylistTrack(playlistId: string, from: number, to: number): void;
  /**
   * Pleylistni o'chiradi. Serverga `DELETE_GRACE_MS` dan keyin yuboriladi,
   * shu vaqt ichida `restorePlaylist` bilan qaytarish mumkin. Qaytaradi: o'chirilgan pleylist va uning o'rni.
   */
  deletePlaylist(playlistId: string): { playlist: LocalPlaylist; index: number } | null;
  restorePlaylist(playlist: LocalPlaylist, index: number): void;
  pendingDeletes: PendingPlaylistDelete[];
  /** Server tasdiqlagan tahrir (nom, tavsif, muqova, ko'rinish, maxfiy havola) qurilmaga yoziladi. */
  applyPlaylistMeta(
    playlistId: string,
    patch: Partial<
      Pick<LocalPlaylist, 'title' | 'description' | 'visibility' | 'coverUrl' | 'shareToken'>
    >,
  ): void;
  /** Kirgan foydalanuvchi: pleylistlarni server bilan sinxronlash (ilova ochilganda va o'zgarishdan keyin). */
  syncPlaylists(): Promise<void>;
  reset(): void;
}

const HISTORY_LIMIT = 50;
/** O'chirishni bekor qilish oynasi (toast "Bekor qilish" bilan bir xil + zaxira). */
export const DELETE_GRACE_MS = 6000;
let syncing = false;
/** Oxirgi server tarixidan keyin qurilmada tinglangan treklar (server hodisani hali olmagan bo'lishi mumkin). */
let recentLocal: string[] = [];
let syncTimer: ReturnType<typeof setTimeout> | null = null;
/** O'zgarishlar ketma-ket bo'lsa bitta sinxronlash (debounce). */
function scheduleSync(delayMs = 1500) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void useLibrary.getState().syncPlaylists();
  }, delayMs);
}

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      likedIds: [],
      likedTracks: {},
      followedArtistIds: [],
      history: [],
      playlists: [],
      pendingDeletes: [],
      trackCache: {},

      async hydrateLikes() {
        try {
          const items = await api.me.likes();
          set({
            likedIds: items.map((t) => t.id),
            likedTracks: Object.fromEntries(items.map((t) => [t.id, t])),
          });
        } catch (e) {
          logger.warn('likes hydrate failed', e);
        }
      },

      async hydrateFollows() {
        try {
          const items = await listenerApi.followedArtists();
          set({ followedArtistIds: items.map((a) => a.id) });
        } catch (e) {
          logger.warn('follows hydrate failed', e);
        }
      },

      async hydrateHistory() {
        try {
          const page = await listenerApi.history();
          const server = page.items.map((i) => i.track);
          set((s) => {
            const local = recentLocal
              .map((id) => s.history.find((t) => t.id === id))
              .filter((t): t is TrackSummary => Boolean(t));
            const seen = new Set<string>();
            const history = [...local, ...server]
              .filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)))
              .slice(0, HISTORY_LIMIT);
            return {
              history,
              trackCache: { ...s.trackCache, ...Object.fromEntries(server.map((t) => [t.id, t])) },
            };
          });
          recentLocal = [];
        } catch (e) {
          logger.warn('history hydrate failed', e);
        }
      },

      async clearServerHistory() {
        try {
          await listenerApi.clearHistory();
        } catch (e) {
          logger.warn('history clear failed', e);
          return false;
        }
        recentLocal = [];
        set({ history: [] });
        return true;
      },

      isLiked: (id) => get().likedIds.includes(id),

      async toggleLike(track) {
        const wasLiked = get().likedIds.includes(track.id);
        const apply = (liked: boolean) =>
          set((s) => {
            const likedTracks = { ...s.likedTracks };
            if (liked) likedTracks[track.id] = track;
            else delete likedTracks[track.id];
            return {
              likedIds: liked
                ? [track.id, ...s.likedIds.filter((x) => x !== track.id)]
                : s.likedIds.filter((x) => x !== track.id),
              likedTracks,
            };
          });
        apply(!wasLiked);
        try {
          await (wasLiked ? api.me.unlike(track.id) : api.me.like(track.id));
          return !wasLiked;
        } catch (e) {
          apply(wasLiked);
          throw e;
        }
      },

      async toggleFollow(artistId) {
        const was = get().followedArtistIds.includes(artistId);
        const apply = (on: boolean) =>
          set((s) => ({
            followedArtistIds: on
              ? [...s.followedArtistIds, artistId]
              : s.followedArtistIds.filter((x) => x !== artistId),
          }));
        apply(!was);
        try {
          await (was ? api.me.unfollow(artistId) : api.me.follow(artistId));
          return !was;
        } catch (e) {
          apply(was);
          throw e;
        }
      },

      pushHistory(track) {
        recentLocal = [track.id, ...recentLocal.filter((x) => x !== track.id)].slice(
          0,
          HISTORY_LIMIT,
        );
        set((s) => ({
          history: [track, ...s.history.filter((t) => t.id !== track.id)].slice(0, HISTORY_LIMIT),
          trackCache: { ...s.trackCache, [track.id]: track },
        }));
      },

      clearHistory: () => set({ history: [] }),

      pushTrackCache(track) {
        set((s) => ({ trackCache: { ...s.trackCache, [track.id]: track } }));
      },

      createPlaylist(title) {
        const pl: LocalPlaylist = {
          id: `local-${Date.now().toString(36)}`,
          title: title.trim(),
          trackIds: [],
          createdAt: Date.now(),
        };
        set((s) => ({ playlists: [pl, ...s.playlists] }));
        scheduleSync();
        return pl;
      },

      addToPlaylist(playlistId, track) {
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId && !p.trackIds.includes(track.id)
              ? { ...p, trackIds: [...p.trackIds, track.id], dirty: true }
              : p,
          ),
          trackCache: { ...s.trackCache, [track.id]: track },
        }));
        scheduleSync();
      },

      removeFromPlaylist(playlistId, trackId) {
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId
              ? { ...p, trackIds: p.trackIds.filter((x) => x !== trackId), dirty: true }
              : p,
          ),
        }));
        scheduleSync();
      },

      applyPlaylistMeta(playlistId, patch) {
        set((s) => ({
          playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, ...patch } : p)),
        }));
      },

      insertIntoPlaylist(playlistId, trackId, index) {
        set((s) => ({
          playlists: s.playlists.map((p) => {
            if (p.id !== playlistId || p.trackIds.includes(trackId)) return p;
            const ids = [...p.trackIds];
            ids.splice(Math.max(0, Math.min(ids.length, index)), 0, trackId);
            return { ...p, trackIds: ids, dirty: true };
          }),
        }));
        scheduleSync();
      },

      movePlaylistTrack(playlistId, from, to) {
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId
              ? { ...p, trackIds: moveItem(p.trackIds, from, to), dirty: true }
              : p,
          ),
        }));
        scheduleSync();
      },

      deletePlaylist(playlistId) {
        const list = get().playlists;
        const index = list.findIndex((p) => p.id === playlistId);
        const playlist = list[index];
        if (!playlist) return null;
        set((s) => ({
          playlists: s.playlists.filter((p) => p.id !== playlistId),
          pendingDeletes: playlist.remoteId
            ? [
                ...s.pendingDeletes.filter((d) => d.remoteId !== playlist.remoteId),
                { remoteId: playlist.remoteId },
              ]
            : s.pendingDeletes,
        }));
        if (playlist.remoteId) scheduleSync(DELETE_GRACE_MS);
        return { playlist, index };
      },

      restorePlaylist(playlist, index) {
        set((s) => {
          if (s.playlists.some((p) => p.id === playlist.id)) return s;
          const stillPending = playlist.remoteId
            ? s.pendingDeletes.some((d) => d.remoteId === playlist.remoteId)
            : false;
          // Serverdan allaqachon o'chirilgan bo'lsa — yangi pleylist sifatida qayta yaratiladi
          const restored: LocalPlaylist =
            playlist.remoteId && !stillPending
              ? { ...playlist, remoteId: undefined, dirty: true }
              : playlist;
          const next = [...s.playlists];
          next.splice(Math.max(0, Math.min(next.length, index)), 0, restored);
          return {
            playlists: next,
            pendingDeletes: s.pendingDeletes.filter((d) => d.remoteId !== playlist.remoteId),
          };
        });
        scheduleSync();
      },

      async syncPlaylists() {
        if (syncing || !(await client.hasTokens())) return;
        syncing = true;
        try {
          // 1) Kutilayotgan o'chirishlar
          for (const d of get().pendingDeletes) {
            try {
              await api.playlists.remove(d.remoteId);
              set((s) => ({
                pendingDeletes: s.pendingDeletes.filter((x) => x.remoteId !== d.remoteId),
              }));
            } catch (e) {
              // 404 — serverda allaqachon yo'q: ro'yxatdan olib tashlaymiz; boshqa xato — keyingi safar
              if ((e as { statusCode?: number }).statusCode === 404)
                set((s) => ({
                  pendingDeletes: s.pendingDeletes.filter((x) => x.remoteId !== d.remoteId),
                }));
              else logger.warn('playlist delete failed', e);
            }
          }
          const before = get().playlists;
          const res = await syncPlaylists(before, {
            ...api.playlists,
            ignoreRemoteIds: get().pendingDeletes.map((d) => d.remoteId),
          });
          set((s) => {
            // Sinxronlash davomida qilingan mahalliy o'zgarishlar yo'qolmasin: ular keyingi safar yuboriladi.
            const changedMeanwhile = s.playlists.filter((p) => !before.includes(p));
            const merged = res.playlists.map(
              (p) => changedMeanwhile.find((c) => c.id === p.id) ?? p,
            );
            const fresh = changedMeanwhile.filter((c) => !merged.some((p) => p.id === c.id));
            return {
              playlists: [...fresh, ...merged],
              trackCache: {
                ...s.trackCache,
                ...Object.fromEntries(res.tracks.map((t) => [t.id, t])),
              },
            };
          });
          if (res.errors) logger.warn('playlist sync: errors', res.errors);
        } catch (e) {
          logger.warn('playlist sync failed', e);
        } finally {
          syncing = false;
        }
      },

      reset: () => {
        recentLocal = [];
        set({
          likedIds: [],
          likedTracks: {},
          followedArtistIds: [],
          history: [],
          playlists: [],
          pendingDeletes: [],
          trackCache: {},
        });
      },
    }),
    {
      name: 'zornavo.library.v1',
      storage: createJSONStorage(() => kvStorage),
      partialize: (s) => ({
        history: s.history,
        playlists: s.playlists,
        pendingDeletes: s.pendingDeletes,
        trackCache: s.trackCache,
      }),
    },
  ),
);
