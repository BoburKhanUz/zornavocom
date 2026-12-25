import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAccountT } from '@/account/i18n';
import type { TrackSummary } from '@zornavo/shared';
import { ActionsEnd, DetailLayout } from '@/components/DetailLayout';
import { ReorderableTrackList } from '@/components/ReorderableTrackList';
import { TrackRow } from '@/components/TrackRow';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';
import { useAuth } from '@/stores/auth';
import { useDownloads } from '@/lib/offline/downloads';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { ShuffleOnlyHint } from '@/components/premium/FreeTierBanners';
import { shuffleContextOf } from '@zornavo/shared';

const LIKED_COVER = 'liked';

/** Tasdiqlash oynasi (tizim Alert): bekor qilish + xavfli amal. */
function confirm(
  title: string,
  message: string,
  confirmLabel: string,
  cancelLabel: string,
  onConfirm: () => void,
) {
  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

/** Lokal pleylistlar: "liked", "history" va foydalanuvchi yaratganlari (local-*) / sinxronlanganlari (remote-*). */
export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { t: ta } = useAccountT();
  const status = useAuth((s) => s.status);
  const likedIds = useLibrary((s) => s.likedIds);
  const likedTracks = useLibrary((s) => s.likedTracks);
  const history = useLibrary((s) => s.history);
  const playlists = useLibrary((s) => s.playlists);
  const cache = useLibrary((s) => s.trackCache);
  const clearServerHistory = useLibrary((s) => s.clearServerHistory);
  const hydrateHistory = useLibrary((s) => s.hydrateHistory);
  // Havola server ID'si bilan kelsa (`/playlist/<uuid>`) — qurilmadagi sinxron nusxasi
  const local = playlists.find((p) => p.id === id) ?? playlists.find((p) => p.remoteId === id);
  const downloadIds = useDownloads((s) => s.ids);
  const [editing, setEditing] = useState(false);

  const { title, raw, accent, empty } = useMemo(() => {
    if (id === 'liked')
      return {
        title: t('library.liked'),
        raw: likedIds
          .map((x) => likedTracks[x] ?? cache[x])
          .filter((x): x is TrackSummary => Boolean(x)),
        accent: '#b45309',
        empty: { title: t('library.emptyLiked'), hint: t('library.emptyLikedHint') },
      };
    if (id === 'downloads')
      return {
        title: t('library.downloads'),
        raw: downloadIds
          .map((x) => likedTracks[x] ?? cache[x])
          .filter((x): x is TrackSummary => Boolean(x)),
        accent: '#3f3f46',
        empty: { title: t('library.downloads'), hint: t('library.downloadsHint') },
      };
    if (id === 'history')
      return {
        title: t('library.history'),
        raw: history,
        accent: '#1e3a8a',
        empty: { title: t('library.emptyHistory'), hint: t('library.emptyHistoryHint') },
      };
    return {
      title: local?.title ?? t('errors.notFound'),
      raw: (local?.trackIds ?? [])
        .map((x) => cache[x])
        .filter((x): x is TrackSummary => Boolean(x)),
      accent: '#4c1d95',
      empty: { title: t('library.emptyPlaylist'), hint: undefined },
    };
  }, [id, likedIds, likedTracks, cache, history, local, downloadIds, t]);

  // Tarix server bilan sinxron (boshqa qurilmadagi tinglashlar ham ko'rinadi).
  useEffect(() => {
    if (id === 'history' && status === 'authed') void hydrateHistory();
  }, [id, status, hydrateHistory]);

  const tracks = useVisibleTracks(raw);
  // Statistika va bepul tarif cheklovi uchun manba: "Yoqqanlar" — library/liked, tarix va yuklanganlar — library,
  // foydalanuvchi pleylistlari — playlist.
  const ctx: { playSource: 'library' | 'playlist'; contextId: string } =
    id === 'liked' || id === 'history' || id === 'downloads'
      ? { playSource: 'library', contextId: id }
      : { playSource: 'playlist', contextId: id };
  const playingHere = usePlayer((s) => s.source === title && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (status !== 'authed') {
    return (
      <DetailLayout title={title} coverUri={LIKED_COVER} accentColor={accent}>
        <EmptyState
          icon="lock-closed-outline"
          title={t('errors.loginRequired')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </DetailLayout>
    );
  }

  // Tahrirlash faqat foydalanuvchi pleylistida; yashirilgan (18+) treklar bo'lsa tartib buzilmasin
  const editable = Boolean(local) && raw.length === tracks.length;
  const lib = useLibrary.getState();

  const onMove = (from: number, to: number) => {
    if (!local) return;
    const tr = tracks[from];
    lib.movePlaylistTrack(local.id, from, to);
    if (tr)
      AccessibilityInfo.announceForAccessibility(
        t('reorder.moved', { title: tr.title, position: to + 1 }),
      );
  };
  const onRemove = (index: number) => {
    const tr = tracks[index];
    if (!local || !tr) return;
    const at = local.trackIds.indexOf(tr.id);
    lib.removeFromPlaylist(local.id, tr.id);
    toast({
      message: t('playlistEdit.trackRemoved', { title: tr.title }),
      actionLabel: t('common.undo'),
      onAction: () => lib.insertIntoPlaylist(local.id, tr.id, at),
    });
  };
  const onDelete = () => {
    if (!local) return;
    confirm(
      t('playlistEdit.deleteTitle', { title: local.title }),
      t('playlistEdit.deleteText'),
      t('playlistEdit.deleteConfirm'),
      t('common.cancel'),
      () => {
        const removed = lib.deletePlaylist(local.id);
        if (!removed) return;
        router.back();
        toast({
          message: t('playlistEdit.deleted', { title: local.title }),
          actionLabel: t('common.undo'),
          onAction: () => useLibrary.getState().restorePlaylist(removed.playlist, removed.index),
        });
      },
    );
  };
  const onClearHistory = () =>
    confirm(
      t('playlistEdit.clearHistoryTitle'),
      t('playlistEdit.clearHistoryText'),
      t('playlistEdit.clearHistoryConfirm'),
      t('common.cancel'),
      () => {
        // Tarix serverda ham o'chiriladi (barcha qurilmalarda) — shu sababli "bekor qilish" yo'q.
        void clearServerHistory().then((ok) =>
          toast(
            ok
              ? { message: t('toast.historyCleared') }
              : { message: t('errors.generic'), tone: 'error' },
          ),
        );
      },
    );

  const subtitle = `${t('library.byYou')} · ${t('library.tracksCount', { count: tracks.length })}`;

  return (
    <DetailLayout
      title={title}
      coverUri={local?.coverUrl ?? tracks[0]?.coverUrl}
      accentColor={accent}
      subtitle={<Text variant="caption">{subtitle}</Text>}
      actions={
        <>
          {tracks.length > 0 && !editing ? (
            <IconButton
              icon="shuffle"
              label={t('common.shufflePlay')}
              onPress={() => void playTracks(tracks, 0, { source: title, ...ctx, shuffle: true })}
            />
          ) : null}
          {id === 'history' && tracks.length > 0 ? (
            <IconButton
              icon="trash-outline"
              label={t('library.clearHistory')}
              color={colors.textSecondary}
              onPress={onClearHistory}
            />
          ) : null}
          {local && editable && tracks.length > 0 ? (
            <IconButton
              icon={editing ? 'checkmark' : 'create-outline'}
              label={editing ? t('playlistEdit.done') : t('playlistEdit.edit')}
              selected={editing}
              color={editing ? colors.accent : colors.textSecondary}
              onPress={() => setEditing((v) => !v)}
              testID="playlist-edit"
            />
          ) : null}
          {local && !editing ? (
            <IconButton
              icon="options-outline"
              label={ta('playlistEdit.title')}
              color={colors.textSecondary}
              onPress={() => router.push(`/playlist/edit/${local.id}`)}
              testID="edit-playlist"
            />
          ) : null}
          {local ? (
            <IconButton
              icon="trash-outline"
              label={t('playlistEdit.delete')}
              color={colors.textSecondary}
              onPress={onDelete}
              testID="playlist-delete"
            />
          ) : null}
          <ActionsEnd>
            {tracks.length > 0 && !editing ? (
              <PlayPauseButton
                playing={playingHere}
                onPress={() =>
                  playingHere
                    ? void togglePlay()
                    : void playTracks(tracks, 0, { source: title, ...ctx })
                }
                size={56}
              />
            ) : null}
          </ActionsEnd>
        </>
      }
    >
      {tracks.length === 0 ? (
        <View>
          <EmptyState
            icon={id === 'liked' ? 'heart-outline' : 'musical-notes-outline'}
            title={empty.title}
            hint={empty.hint}
          />
          <Button
            title={t('library.findMusic')}
            kind="secondary"
            onPress={() => router.navigate('/search')}
            style={styles.find}
          />
        </View>
      ) : editing && editable ? (
        <View>
          <Text variant="caption" style={styles.editHint}>
            {t('reorder.hint')}
          </Text>
          <ReorderableTrackList tracks={tracks} onMove={onMove} onRemove={onRemove} />
        </View>
      ) : (
        <>
          {shuffleContextOf(ctx.playSource, ctx.contextId) ? (
            <ShuffleOnlyHint style={styles.shuffleHint} />
          ) : null}
          {tracks.map((tr, i) => (
            <TrackRow
              key={tr.id}
              track={tr}
              onPress={() => void playTracks(tracks, i, { source: title, ...ctx })}
            />
          ))}
        </>
      )}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shuffleHint: { marginHorizontal: 16, marginBottom: 8 },
  find: { alignSelf: 'center' },
  editHint: { paddingHorizontal: 16, paddingBottom: 8 },
});
