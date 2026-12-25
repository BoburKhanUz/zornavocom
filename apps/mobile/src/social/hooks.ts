import type { ToggleResult } from '@zornavo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { queryClient } from '@/api/hooks';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { socialApi } from './api';
import { socialT } from './i18n';

const useAuthed = () => useAuth((s) => s.status === 'authed');
const useUid = () => useAuth((s) => s.user?.id ?? 'guest');

export const sk = {
  comments: (trackId: string) => ['social', 'comments', trackId] as const,
  replies: (commentId: string) => ['social', 'replies', commentId] as const,
  recommendations: (uid: string) => ['social', 'recommendations', uid] as const,
  discoverWeekly: (uid: string) => ['social', 'discover-weekly', uid] as const,
  moods: ['social', 'moods'] as const,
  mood: (id: string, uid: string) => ['social', 'mood', id, uid] as const,
  savedAlbums: (uid: string) => ['social', 'saved-albums', uid] as const,
  followedPlaylists: (uid: string) => ['social', 'followed-playlists', uid] as const,
  user: (id: string, uid: string) => ['social', 'user', id, uid] as const,
  userPlaylists: (id: string) => ['social', 'user-playlists', id] as const,
  followedUsers: (uid: string) => ['social', 'followed-users', uid] as const,
  sharedPlaylist: (token: string) => ['social', 'shared-playlist', token] as const,
};

export const useRecommendations = () => {
  const uid = useUid();
  return useQuery({
    queryKey: sk.recommendations(uid),
    queryFn: socialApi.recommendations,
    enabled: useAuthed(),
  });
};
export const useDiscoverWeekly = () => {
  const uid = useUid();
  return useQuery({
    queryKey: sk.discoverWeekly(uid),
    queryFn: socialApi.discoverWeekly,
    enabled: useAuthed(),
  });
};
/** `enabled` — `listener.moods` bayrog'i (o'chiq bo'lsa so'rov yuborilmaydi). */
export const useMoods = (enabled = true) =>
  useQuery({ queryKey: sk.moods, queryFn: socialApi.moods, staleTime: 3600_000, enabled });
export const useMood = (id: string, enabled = true) => {
  const uid = useUid();
  return useQuery({
    queryKey: sk.mood(id, uid),
    queryFn: () => socialApi.mood(id),
    enabled: Boolean(id) && enabled,
  });
};
export const useSavedAlbums = () => {
  const uid = useUid();
  return useQuery({
    queryKey: sk.savedAlbums(uid),
    queryFn: socialApi.savedAlbums,
    enabled: useAuthed(),
  });
};
export const useFollowedPlaylists = () => {
  const uid = useUid();
  return useQuery({
    queryKey: sk.followedPlaylists(uid),
    queryFn: socialApi.followedPlaylists,
    enabled: useAuthed(),
  });
};
export const useFollowedUsers = () => {
  const uid = useUid();
  return useQuery({
    queryKey: sk.followedUsers(uid),
    queryFn: socialApi.followedUsers,
    enabled: useAuthed(),
  });
};
export const usePublicUser = (id: string) => {
  const uid = useUid();
  return useQuery({ queryKey: sk.user(id, uid), queryFn: () => socialApi.user(id) });
};
export const useUserPlaylists = (id: string) =>
  useQuery({ queryKey: sk.userPlaylists(id), queryFn: () => socialApi.userPlaylists(id) });
export const useSharedPlaylist = (token: string) =>
  useQuery({ queryKey: sk.sharedPlaylist(token), queryFn: () => socialApi.sharedPlaylist(token) });

/** Umumiy "yoqish/o'chirish" mutatsiyasi: xatoda toast, muvaffaqiyatda tegishli kesh yangilanadi. */
function useToggle(
  fn: (on: boolean) => Promise<ToggleResult>,
  invalidate: readonly (readonly string[])[],
  messages?: { on: string; off: string },
) {
  return useMutation({
    mutationFn: fn,
    onSuccess: (_r, on) => {
      for (const key of invalidate) void queryClient.invalidateQueries({ queryKey: key });
      if (messages) toast({ message: socialT(on ? messages.on : messages.off), tone: 'success' });
    },
    onError: () => toast({ message: socialT('actionFailed'), tone: 'error' }),
  });
}

export const useSaveAlbum = (albumId: string) =>
  useToggle((on) => socialApi.saveAlbum(albumId, on), [['social', 'saved-albums']], {
    on: 'albumSaved',
    off: 'albumRemoved',
  });
export const useFollowPlaylist = (playlistId: string) =>
  useToggle(
    (on) => socialApi.followPlaylist(playlistId, on),
    [
      ['social', 'followed-playlists'],
      ['social', 'mood'],
    ],
    { on: 'playlistFollowed', off: 'playlistUnfollowed' },
  );
export const useFollowUser = (userId: string) =>
  useToggle(
    (on) => socialApi.followUser(userId, on),
    [
      ['social', 'user', userId],
      ['social', 'followed-users'],
    ],
  );
