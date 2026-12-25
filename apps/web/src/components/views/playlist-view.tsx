'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TrackSummary } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GripVertical, Link2, ListMusic, Lock, Globe2, Pencil, Shuffle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { PlaylistEditDialog } from '@/components/account/playlist-edit-dialog';
import { ReportButton } from '@/components/account/report-dialog';
import { usePlayContext } from '@/components/cards/use-play-context';
import { ActionBar, DetailHero, Dot } from '@/components/detail/detail-hero';
import { usePageChrome } from '@/components/layout/page-chrome';
import { ShareButton, ToggleChip } from '@/components/social/action-buttons';
import { useFollowPlaylist } from '@/hooks/use-social';
import { sk } from '@/lib/social-keys';
import Link from 'next/link';
import { TrackList } from '@/components/track/track-list';
import { ShuffleOnlyHint } from '@/components/premium/shuffle-only-hint';
import { TrackRow } from '@/components/track/track-row';
import { IconButton } from '@/components/ui/icon-button';
import { PlayButton } from '@/components/ui/play-button';
import { HeroSkeleton, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { useVisibleTracks } from '@/hooks/use-visible-tracks';
import { api, isApiError } from '@/lib/api';
import type { PlaylistDetail } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { getPlayerStore } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { NotFoundState } from './not-found-state';
import { totalDurationLabel } from './album-view';

function SortableTrack({
  track,
  index,
  onPlay,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  track: TrackSummary;
  index: number;
  onPlay(i: number): void;
  onRemove(): void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const t = useTranslations('queue');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: track.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && 'relative z-10 rounded-md bg-elevated shadow-pop')}
    >
      <TrackRow
        track={track}
        index={index}
        onPlay={onPlay}
        tabIndex={index === 0 ? 0 : -1}
        menuContext={{ onRemove, onMoveUp, onMoveDown }}
        dragHandle={
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={t('dragHandle', { title: track.title })}
            onClick={(e) => e.stopPropagation()}
            className="-ml-1 flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-3 hover:text-fg active:cursor-grabbing"
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        }
      />
    </div>
  );
}

/** Foydalanuvchi pleylisti: sudrab tartiblash va olib tashlash (Qaytarish bilan). */
function EditableTracks({ playlist }: { playlist: PlaylistDetail }) {
  const t = useTranslations();
  const qc = useQueryClient();
  const tracks = useVisibleTracks(playlist.tracks);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const setTracks = (next: TrackSummary[]) =>
    qc.setQueryData<PlaylistDetail>(qk.playlist(playlist.id), (old) =>
      old ? { ...old, tracks: next, trackCount: next.length } : old,
    );

  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.library.reorderPlaylist(playlist.id, ids),
    onError: () => {
      toast({ message: t('toast.error'), tone: 'error' });
      void qc.invalidateQueries({ queryKey: qk.playlist(playlist.id) });
    },
  });

  const remove = (track: TrackSummary) => {
    const before = playlist.tracks;
    setTracks(before.filter((x) => x.id !== track.id));
    let undone = false;
    toast({
      message: t('toast.removedFromPlaylist'),
      action: {
        label: t('toast.undo'),
        onClick: () => {
          undone = true;
          setTracks(before);
        },
      },
    });
    // Qaytarish imkoniyati uchun so'rov biroz kechiktiriladi
    setTimeout(() => {
      if (undone) return;
      api.library
        .removeFromPlaylist(playlist.id, track.id)
        .then(() => qc.invalidateQueries({ queryKey: qk.playlists }))
        .catch(() => {
          setTracks(before);
          toast({ message: t('toast.error'), tone: 'error' });
        });
    }, 6000);
  };

  const moveTo = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to || to >= playlist.tracks.length) return;
    const next = arrayMove(playlist.tracks, from, to);
    setTracks(next);
    reorder.mutate(next.map((x) => x.id));
  };

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = playlist.tracks.findIndex((x) => x.id === e.active.id);
    const to = playlist.tracks.findIndex((x) => x.id === e.over!.id);
    moveTo(from, to);
  };

  const titleOf = (id: string | number) => playlist.tracks.find((x) => x.id === id)?.title ?? '';
  const posOf = (id: string | number) => playlist.tracks.findIndex((x) => x.id === id) + 1;
  // dnd-kit ekran o'quvchi e'lonlari (standart inglizcha matnlar o'rniga)
  const accessibility = {
    screenReaderInstructions: { draggable: t('dnd.instructions') },
    announcements: {
      onDragStart: ({ active }: { active: { id: string | number } }) =>
        t('dnd.picked', { title: titleOf(active.id), position: posOf(active.id) }),
      onDragOver: ({
        active,
        over,
      }: {
        active: { id: string | number };
        over: { id: string | number } | null;
      }) =>
        over ? t('dnd.over', { title: titleOf(active.id), position: posOf(over.id) }) : undefined,
      onDragEnd: ({
        active,
        over,
      }: {
        active: { id: string | number };
        over: { id: string | number } | null;
      }) =>
        over
          ? t('dnd.dropped', { title: titleOf(active.id), position: posOf(over.id) })
          : t('dnd.cancelled', { title: titleOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: string | number } }) =>
        t('dnd.cancelled', { title: titleOf(active.id) }),
    },
  };

  const onPlay = (i: number) =>
    void getPlayerStore().getState().playQueue(tracks, i, 'playlist', playlist.id);
  return (
    <>
      <p className="mb-2 px-3 text-xs text-fg-3">{t('playlist.reorderHint')}</p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={accessibility}
      >
        <SortableContext items={tracks.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          <div role="list" aria-label={playlist.title} className="space-y-px">
            {tracks.map((track, i) => (
              <SortableTrack
                key={track.id}
                track={track}
                index={i}
                onPlay={onPlay}
                onRemove={() => remove(track)}
                onMoveUp={i > 0 ? () => moveTo(i, i - 1) : undefined}
                onMoveDown={i < tracks.length - 1 ? () => moveTo(i, i + 1) : undefined}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </>
  );
}

function FollowPlaylistButton({
  playlist,
  queryKey,
}: {
  playlist: PlaylistDetail;
  queryKey: readonly unknown[];
}) {
  const t = useTranslations('social');
  const { followed, toggle, pending } = useFollowPlaylist(playlist, queryKey);
  return (
    <ToggleChip
      active={followed}
      onClick={toggle}
      busy={pending}
      label={t('follow')}
      activeLabel={t('following')}
    />
  );
}

/** `shareToken` berilsa — maxfiy havola orqali (`/playlist/shared/:token`) ochiladi. */
export function PlaylistView({ id, shareToken }: { id: string; shareToken?: string }) {
  const t = useTranslations();
  const ta = useTranslations('account.playlistEdit');
  const user = useAuth((s) => s.user);
  const [editOpen, setEditOpen] = useState(false);
  const queryKey = shareToken ? sk.sharedPlaylist(shareToken) : qk.playlist(id);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () => (shareToken ? api.social.sharedPlaylist(shareToken) : api.playlist(id)),
  });
  const color = useDominantColor(data?.coverUrl);
  usePageChrome(data?.title, data ? color : null);
  const { playing, loading, toggle } = usePlayContext(
    id,
    'playlist',
    async () =>
      data?.tracks ??
      (await (shareToken ? api.social.sharedPlaylist(shareToken) : api.playlist(id))).tracks,
    queryKey,
  );
  const own = useMemo(
    () => Boolean(data && !data.editorial && user && (data.isOwner ?? data.owner?.id === user.id)),
    [data, user],
  );
  const canEdit = own;
  const pid = data?.id ?? id;
  const visibility = data?.visibility ?? (data?.isPublic ? 'public' : 'private');

  if (isError)
    return isApiError(error) && error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void refetch()} />
    );
  if (isLoading || !data)
    return (
      <div>
        <HeroSkeleton />
        <div className="px-4 md:px-6 lg:px-8">
          <div className="skeleton my-4 size-14 rounded-full" />
          <TrackListSkeleton rows={6} />
        </div>
      </div>
    );

  return (
    <div>
      <DetailHero
        color={color}
        coverUrl={data.coverUrl}
        title={data.title}
        label={
          shareToken
            ? t('social.sharedPlaylist')
            : data.editorial
              ? t('playlist.editorial')
              : t('playlist.label')
        }
        description={data.description}
        meta={
          <>
            {data.owner && !data.editorial ? (
              <Link
                href={`/user/${data.owner.id}`}
                className="font-bold text-white hover:underline"
              >
                {data.owner.displayName}
              </Link>
            ) : (
              <span className="font-bold text-white">{data.owner?.displayName || 'ZoʻrNavo'}</span>
            )}
            <Dot />
            {!data.editorial && (
              <>
                <span className="inline-flex items-center gap-1">
                  {visibility === 'public' ? (
                    <Globe2 className="size-3.5" aria-hidden />
                  ) : visibility === 'unlisted' ? (
                    <Link2 className="size-3.5" aria-hidden />
                  ) : (
                    <Lock className="size-3.5" aria-hidden />
                  )}
                  {visibility === 'public'
                    ? t('playlist.public')
                    : visibility === 'unlisted'
                      ? ta('vis.unlisted')
                      : t('playlist.private')}
                </span>
                <Dot />
              </>
            )}
            <span>
              {t('common.tracks', { count: data.tracks.length })}
              {data.tracks.length > 0 && (
                <span className="text-white/70">
                  , {totalDurationLabel(t, data.totalDurationSec)}
                </span>
              )}
            </span>
          </>
        }
      />
      <ActionBar>
        <PlayButton
          playing={playing}
          loading={loading}
          onClick={() => void toggle()}
          label={playing ? t('player.pause') : t('a11y.playCollection', { title: data.title })}
          size="lg"
          className={cn(data.tracks.length === 0 && 'pointer-events-none opacity-40')}
        />
        <IconButton
          label={t('common.shuffle')}
          size="lg"
          disabled={data.tracks.length === 0}
          onClick={() => {
            const p = getPlayerStore().getState();
            if (!p.shuffle) p.toggleShuffle();
            void p.playQueue(
              data.tracks,
              Math.floor(Math.random() * data.tracks.length),
              'playlist',
              id,
            );
          }}
        >
          <Shuffle className="size-6" aria-hidden />
        </IconButton>
        {!own && (data.editorial || data.isPublic) && (
          <FollowPlaylistButton playlist={data} queryKey={queryKey} />
        )}
        <ShareButton
          target={{ type: 'playlist', id: pid, title: data.title }}
          shareToken={own && !data.isPublic ? data.shareToken : null}
        />
        {own ? (
          <IconButton
            label={ta('edit')}
            size="lg"
            onClick={() => setEditOpen(true)}
            className="ml-auto"
            data-testid="edit-playlist"
          >
            <Pencil className="size-5" aria-hidden />
          </IconButton>
        ) : (
          !data.editorial && (
            <ReportButton targetType="playlist" targetId={data.id} className="ml-auto" />
          )
        )}
      </ActionBar>
      {own && (
        <PlaylistEditDialog
          open={editOpen}
          onClose={() => setEditOpen(false)}
          playlist={data}
          queryKey={queryKey}
        />
      )}
      <div className="px-2 pb-10 md:px-4 lg:px-6">
        <ShuffleOnlyHint className="mx-1 mb-3" />
        {data.tracks.length === 0 ? (
          <EmptyState
            icon={ListMusic}
            title={t('playlist.empty')}
            description={t('playlist.emptyHint')}
            action={canEdit ? { label: t('playlist.emptyAction'), href: '/search' } : undefined}
          />
        ) : canEdit ? (
          <EditableTracks playlist={data} />
        ) : (
          <TrackList
            tracks={data.tracks}
            source="playlist"
            contextId={id}
            showHeader
            label={data.title}
          />
        )}
      </div>
    </div>
  );
}
