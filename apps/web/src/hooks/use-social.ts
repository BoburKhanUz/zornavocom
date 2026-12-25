'use client';

import type { AlbumSummary, PublicUserProfile } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import type { PlaylistDetail } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { sk } from '@/lib/social-keys';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { useIsAuthed } from './use-library';

export function useSavedAlbums() {
  const authed = useIsAuthed();
  return useQuery({
    queryKey: sk.savedAlbums,
    queryFn: api.library.savedAlbums,
    enabled: authed,
    staleTime: 60_000,
  });
}

/** Albomni kutubxonaga saqlash (optimistik; xatoda qaytariladi). */
export function useSaveAlbum(album: AlbumSummary) {
  const t = useTranslations('social');
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const { data } = useSavedAlbums();
  const saved = authed && Boolean(data?.some((a) => a.id === album.id));
  const m = useMutation({
    mutationFn: (on: boolean) => api.social.saveAlbum(album.id, on),
    onMutate: async (on) => {
      await qc.cancelQueries({ queryKey: sk.savedAlbums });
      const prev = qc.getQueryData<AlbumSummary[]>(sk.savedAlbums);
      qc.setQueryData<AlbumSummary[]>(sk.savedAlbums, (old = []) =>
        on
          ? [album, ...old.filter((a) => a.id !== album.id)]
          : old.filter((a) => a.id !== album.id),
      );
      return { prev };
    },
    onSuccess: (_d, on) => toast({ message: on ? t('albumSaved') : t('albumRemoved') }),
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(sk.savedAlbums, ctx.prev);
      toast({ message: t('actionFailed'), tone: 'error' });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: sk.savedAlbums }),
  });
  const toggle = useCallback(() => {
    if (!authed) return useUi.getState().openLogin('generic');
    m.mutate(!saved);
  }, [authed, m, saved]);
  return { saved, toggle, pending: m.isPending };
}

/** Pleylistga obuna (kutubxonaga qo'shish). */
export function useFollowPlaylist(
  playlist: PlaylistDetail,
  queryKey: readonly unknown[] = qk.playlist(playlist.id),
) {
  const t = useTranslations('social');
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const followed = authed && Boolean(playlist.followed);
  const m = useMutation({
    mutationFn: (on: boolean) => api.social.followPlaylist(playlist.id, on),
    onMutate: (on) => {
      qc.setQueryData<PlaylistDetail>(queryKey, (old) => (old ? { ...old, followed: on } : old));
    },
    onSuccess: (_d, on) => toast({ message: on ? t('playlistFollowed') : t('playlistUnfollowed') }),
    onError: (_e, on) => {
      qc.setQueryData<PlaylistDetail>(queryKey, (old) => (old ? { ...old, followed: !on } : old));
      toast({ message: t('actionFailed'), tone: 'error' });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.playlists }),
  });
  const toggle = useCallback(() => {
    if (!authed) return useUi.getState().openLogin('generic');
    m.mutate(!followed);
  }, [authed, m, followed]);
  return { followed, toggle, pending: m.isPending };
}

/** Foydalanuvchiga obuna: profil keshidagi hisoblagich serverdan qaytgan qiymat bilan yangilanadi. */
export function useFollowUser(profile: PublicUserProfile) {
  const t = useTranslations('social');
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const key = sk.user(profile.id);
  const m = useMutation({
    mutationFn: (on: boolean) => api.social.followUser(profile.id, on),
    onMutate: (on) => {
      const prev = qc.getQueryData<PublicUserProfile>(key);
      qc.setQueryData<PublicUserProfile>(key, (old) =>
        old
          ? {
              ...old,
              isFollowing: on,
              followerCount: Math.max(0, old.followerCount + (on ? 1 : -1)),
            }
          : old,
      );
      return { prev };
    },
    onSuccess: (r) =>
      qc.setQueryData<PublicUserProfile>(key, (old) =>
        old ? { ...old, isFollowing: r.active, followerCount: r.count } : old,
      ),
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      toast({ message: t('actionFailed'), tone: 'error' });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: sk.followedUsers }),
  });
  const toggle = useCallback(() => {
    if (!authed) return useUi.getState().openLogin('generic');
    m.mutate(!profile.isFollowing);
  }, [authed, m, profile.isFollowing]);
  return { following: authed && profile.isFollowing, toggle, pending: m.isPending };
}
