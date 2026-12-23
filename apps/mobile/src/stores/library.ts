import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { api, client } from '@/api';
import { listenerApi } from '@/api/listener';
import { kvStorage } from '@/lib/kvStorage';
import { logger } from '@/lib/logger';

import { syncPlaylists, type SyncPlaylist } from '@/features/playlistSync';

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
  /** Kirgan foydalanuvchi: pleylistlarni server bilan sinxronlash (ilova ochilganda va o'zgarishdan keyin). */
  syncPlaylists(): Promise<void>;
  reset(): void;
}

const HISTORY_LIMIT = 50;
let syncing = false;
/** Oxirgi server tarixidan keyin qurilmada tinglangan treklar (server hodisani hali olmagan bo'lishi mumkin). */
let recentLocal: string[] = [];
let syncTimer: ReturnType<typeof setTimeout> | null = null;
/** O'zgarishlar ketma-ket bo'lsa bitta sinxronlash (debounce). */
function scheduleSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void useLibrary.getState().syncPlaylists();
  }, 1500);
}

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      likedIds: [],
      likedTracks: {},
      followedArtistIds: [],
      history: [],
      playlists: [],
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
            const local = recentLocal.map((id) => s.history.find((t) => t.id === id)).filter((t): t is TrackSummary => Boolean(t));
            const seen = new Set<string>();
            const history = [...local, ...server].filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true))).slice(0, HISTORY_LIMIT);
            return { history, trackCache: { ...s.trackCache, ...Object.fromEntries(server.map((t) => [t.id, t])) } };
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
              likedIds: liked ? [track.id, ...s.likedIds.filter((x) => x !== track.id)] : s.likedIds.filter((x) => x !== track.id),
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
            followedArtistIds: on ? [...s.followedArtistIds, artistId] : s.followedArtistIds.filter((x) => x !== artistId),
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
        recentLocal = [track.id, ...recentLocal.filter((x) => x !== track.id)].slice(0, HISTORY_LIMIT);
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
            p.id === playlistId && !p.trackIds.includes(track.id) ? { ...p, trackIds: [...p.trackIds, track.id], dirty: true } : p,
          ),
          trackCache: { ...s.trackCache, [track.id]: track },
        }));
        scheduleSync();
      },

      removeFromPlaylist(playlistId, trackId) {
        set((s) => ({
          playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((x) => x !== trackId), dirty: true } : p)),
        }));
        scheduleSync();
      },

      async syncPlaylists() {
        if (syncing || !(await client.hasTokens())) return;
        syncing = true;
        try {
          const before = get().playlists;
          const res = await syncPlaylists(before, api.playlists);
          set((s) => {
            // Sinxronlash davomida qilingan mahalliy o'zgarishlar yo'qolmasin: ular keyingi safar yuboriladi.
            const changedMeanwhile = s.playlists.filter((p) => !before.includes(p));
            const merged = res.playlists.map((p) => changedMeanwhile.find((c) => c.id === p.id) ?? p);
            const fresh = changedMeanwhile.filter((c) => !merged.some((p) => p.id === c.id));
            return {
              playlists: [...fresh, ...merged],
              trackCache: { ...s.trackCache, ...Object.fromEntries(res.tracks.map((t) => [t.id, t])) },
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
        set({ likedIds: [], likedTracks: {}, followedArtistIds: [], history: [], playlists: [], trackCache: {} });
      },
    }),
    {
      name: 'zornavo.library.v1',
      storage: createJSONStorage(() => kvStorage),
      partialize: (s) => ({ history: s.history, playlists: s.playlists, trackCache: s.trackCache }),
    },
  ),
);
