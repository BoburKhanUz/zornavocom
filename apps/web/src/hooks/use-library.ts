'use client';

import type { ArtistSummary, TrackSummary } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import type { PlaylistSummary } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

export const useIsAuthed = () => useAuth((s) => s.status === 'authenticated');

export function useLikedTracks() {
  const authed = useIsAuthed();
  return useQuery({
    queryKey: qk.liked,
    queryFn: api.library.likedTracks,
    enabled: authed,
    staleTime: 60_000,
  });
}

/** Yurakcha holati va optimistik almashtirish (xatoda qaytariladi, olib tashlashda "Qaytarish"). */
export function useLike(track: TrackSummary) {
  const t = useTranslations('toast');
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const { data } = useLikedTracks();
  const liked = authed
    ? data
      ? data.some((x) => x.id === track.id)
      : Boolean(track.liked)
    : false;

  const mutation = useMutation({
    mutationFn: (like: boolean) =>
      like ? api.library.likeTrack(track.id) : api.library.unlikeTrack(track.id),
    onMutate: async (like) => {
      await qc.cancelQueries({ queryKey: qk.liked });
      const prev = qc.getQueryData<TrackSummary[]>(qk.liked);
      qc.setQueryData<TrackSummary[]>(qk.liked, (old = []) =>
        like
          ? [{ ...track, liked: true }, ...old.filter((x) => x.id !== track.id)]
          : old.filter((x) => x.id !== track.id),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.liked, ctx.prev);
      toast({ message: t('error'), tone: 'error' });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.liked }),
  });

  const toggle = useCallback(() => {
    if (!authed) {
      useUi.getState().openLogin('like');
      return;
    }
    const next = !liked;
    mutation.mutate(next);
    if (next) toast({ message: t('liked') });
    else
      toast({
        message: t('unliked'),
        action: { label: t('undo'), onClick: () => mutation.mutate(true) },
      });
  }, [authed, liked, mutation, t]);

  return { liked, toggle };
}

export function useMyPlaylists() {
  const authed = useIsAuthed();
  return useQuery({
    queryKey: qk.playlists,
    queryFn: api.library.playlists,
    enabled: authed,
    staleTime: 60_000,
  });
}

export function useAddToPlaylist() {
  const t = useTranslations('toast');
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ playlist, trackIds }: { playlist: PlaylistSummary; trackIds: string[] }) =>
      api.library.addToPlaylist(playlist.id, trackIds),
    onMutate: ({ playlist, trackIds }) => {
      qc.setQueryData<PlaylistSummary[]>(qk.playlists, (old) =>
        old?.map((p) =>
          p.id === playlist.id ? { ...p, trackCount: p.trackCount + trackIds.length } : p,
        ),
      );
      toast({ message: t('addedToPlaylist', { playlist: playlist.title }) });
    },
    onError: () => toast({ message: t('error'), tone: 'error' }),
    onSettled: (_d, _e, { playlist }) => {
      void qc.invalidateQueries({ queryKey: qk.playlists });
      void qc.invalidateQueries({ queryKey: qk.playlist(playlist.id) });
    },
  });
}

export function useCreatePlaylist() {
  const t = useTranslations('toast');
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ title, trackId }: { title: string; trackId?: string | null }) => {
      const p = await api.library.createPlaylist({ title });
      if (trackId) await api.library.addToPlaylist(p.id, [trackId]);
      return p;
    },
    onSuccess: (p) => toast({ message: t('playlistCreated', { name: p.title }) }),
    onError: () => toast({ message: t('error'), tone: 'error' }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.playlists }),
  });
}

export function useFollowedArtists() {
  const authed = useIsAuthed();
  return useQuery({
    queryKey: qk.following,
    queryFn: api.library.followedArtists,
    enabled: authed,
    staleTime: 60_000,
  });
}

export function useFollow(artist: ArtistSummary, initial?: boolean) {
  const t = useTranslations('toast');
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const { data } = useFollowedArtists();
  const following = authed
    ? data
      ? data.some((a) => a.id === artist.id)
      : Boolean(initial)
    : false;
  const mutation = useMutation({
    mutationFn: (follow: boolean) =>
      follow ? api.library.followArtist(artist.id) : api.library.unfollowArtist(artist.id),
    onMutate: async (follow) => {
      await qc.cancelQueries({ queryKey: qk.following });
      const prev = qc.getQueryData<ArtistSummary[]>(qk.following);
      qc.setQueryData<ArtistSummary[]>(qk.following, (old = []) =>
        follow ? [...old, artist] : old.filter((a) => a.id !== artist.id),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.following, ctx.prev);
      toast({ message: t('error'), tone: 'error' });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.following });
      void qc.invalidateQueries({ queryKey: qk.artist(artist.id) });
    },
  });
  const toggle = useCallback(() => {
    if (!authed) {
      useUi.getState().openLogin('generic');
      return;
    }
    const next = !following;
    mutation.mutate(next);
    toast(
      next
        ? { message: t('followed', { name: artist.name }) }
        : {
            message: t('unfollowed', { name: artist.name }),
            action: { label: t('undo'), onClick: () => mutation.mutate(true) },
          },
    );
  }, [authed, following, mutation, t, artist.name]);
  return { following, toggle };
}

/** 18+ sozlamasiga ko'ra ro'yxatni filtrlaydi. */
export { useVisibleTracks } from './use-visible-tracks';
