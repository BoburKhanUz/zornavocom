import { create } from 'zustand';

interface PageChrome {
  title: string | null;
  color: string | null;
}

interface UiState {
  loginOpen: boolean;
  loginReason: 'play' | 'like' | 'library' | 'generic';
  queueOpen: boolean;
  fullPlayerOpen: boolean;
  fullPlayerView: 'cover' | 'lyrics' | 'queue';
  paletteOpen: boolean;
  /** Klaviatura yorliqlari oynasi (`?`). */
  shortcutsOpen: boolean;
  createPlaylistOpen: boolean;
  /** Yaratilgandan so'ng qo'shiladigan trek */
  createPlaylistTrackId: string | null;
  chrome: PageChrome;
  openLogin(reason?: UiState['loginReason']): void;
  closeLogin(): void;
  toggleQueue(open?: boolean): void;
  setFullPlayer(open: boolean, view?: UiState['fullPlayerView']): void;
  setPalette(open: boolean): void;
  setShortcuts(open: boolean): void;
  openCreatePlaylist(trackId?: string | null): void;
  closeCreatePlaylist(): void;
  setChrome(chrome: Partial<PageChrome>): void;
}

export const useUi = create<UiState>()((set) => ({
  loginOpen: false,
  loginReason: 'generic',
  queueOpen: false,
  fullPlayerOpen: false,
  fullPlayerView: 'cover',
  paletteOpen: false,
  shortcutsOpen: false,
  createPlaylistOpen: false,
  createPlaylistTrackId: null,
  chrome: { title: null, color: null },
  openLogin: (loginReason = 'generic') => set({ loginOpen: true, loginReason }),
  closeLogin: () => set({ loginOpen: false }),
  toggleQueue: (open) => set((s) => ({ queueOpen: open ?? !s.queueOpen })),
  setFullPlayer: (fullPlayerOpen, view) =>
    set((s) => ({ fullPlayerOpen, fullPlayerView: view ?? s.fullPlayerView })),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setShortcuts: (shortcutsOpen) => set({ shortcutsOpen }),
  openCreatePlaylist: (trackId = null) =>
    set({ createPlaylistOpen: true, createPlaylistTrackId: trackId }),
  closeCreatePlaylist: () => set({ createPlaylistOpen: false, createPlaylistTrackId: null }),
  setChrome: (chrome) => set((s) => ({ chrome: { ...s.chrome, ...chrome } })),
}));
