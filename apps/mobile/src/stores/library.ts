import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { api } from '@/api';
import { kvStorage } from '@/lib/kvStorage';
import { logger } from '@/lib/logger';

export interface LocalPlaylist {
  id: string;
  title: string;
  trackIds: string[];
  createdAt: number;
}

interface LibraryState {
  likedIds: string[];
  likedTracks: Record<string, TrackSummary>;
  followedArtistIds: string[];
  history: TrackSummary[];
  playlists: LocalPlaylist[];
  trackCache: Record<string, TrackSummary>;
  hydrateLikes(): Promise<void>;
  isLiked(id: string): boolean;
  /** Optimistik: UI darhol yangilanadi, xato bo'lsa qaytariladi. */
  toggleLike(track: TrackSummary): Promise<boolean>;
  toggleFollow(artistId: string): Promise<boolean>;
  pushHistory(track: TrackSummary): void;
  clearHistory(): void;
  createPlaylist(title: string): LocalPlaylist;
  addToPlaylist(playlistId: string, track: TrackSummary): void;
  removeFromPlaylist(playlistId: string, trackId: string): void;
  reset(): void;
}

const HISTORY_LIMIT = 50;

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
          const res = await api.me.likes();
          set({
            likedIds: res.items.map((t) => t.id),
            likedTracks: Object.fromEntries(res.items.map((t) => [t.id, t])),
          });
        } catch (e) {
          logger.warn('likes hydrate failed', e);
        }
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
        set((s) => ({
          history: [track, ...s.history.filter((t) => t.id !== track.id)].slice(0, HISTORY_LIMIT),
          trackCache: { ...s.trackCache, [track.id]: track },
        }));
      },

      clearHistory: () => set({ history: [] }),

      createPlaylist(title) {
        const pl: LocalPlaylist = {
          id: `local-${Date.now().toString(36)}`,
          title: title.trim(),
          trackIds: [],
          createdAt: Date.now(),
        };
        set((s) => ({ playlists: [pl, ...s.playlists] }));
        return pl;
      },

      addToPlaylist(playlistId, track) {
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId && !p.trackIds.includes(track.id) ? { ...p, trackIds: [...p.trackIds, track.id] } : p,
          ),
          trackCache: { ...s.trackCache, [track.id]: track },
        }));
      },

      removeFromPlaylist(playlistId, trackId) {
        set((s) => ({
          playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((x) => x !== trackId) } : p)),
        }));
      },

      reset: () => set({ likedIds: [], likedTracks: {}, followedArtistIds: [], history: [], playlists: [], trackCache: {} }),
    }),
    {
      name: 'zornavo.library.v1',
      storage: createJSONStorage(() => kvStorage),
      partialize: (s) => ({ history: s.history, playlists: s.playlists, trackCache: s.trackCache }),
    },
  ),
);
