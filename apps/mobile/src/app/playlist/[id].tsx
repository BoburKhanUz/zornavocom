import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAccountT } from '@/account/i18n';
import type { TrackSummary } from '@zornavo/shared';
import { DetailLayout } from '@/components/DetailLayout';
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

const LIKED_COVER = 'liked';

/** Lokal pleylistlar: "liked", "history" va foydalanuvchi yaratganlari (local-*). */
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
  const clearHistory = useLibrary((s) => s.clearHistory);
  const local = playlists.find((p) => p.id === id);
  const downloadIds = useDownloads((s) => s.ids);

  const { title, raw, accent, empty } = useMemo(() => {
    if (id === 'liked')
      return {
        title: t('library.liked'),
        raw: likedIds.map((x) => likedTracks[x] ?? cache[x]).filter((x): x is TrackSummary => Boolean(x)),
        accent: '#b45309',
        empty: { title: t('library.emptyLiked'), hint: t('library.emptyLikedHint') },
      };
    if (id === 'downloads')
      return {
        title: t('library.downloads'),
        raw: downloadIds.map((x) => likedTracks[x] ?? cache[x]).filter((x): x is TrackSummary => Boolean(x)),
        accent: '#3f3f46',
        empty: { title: t('library.downloads'), hint: t('library.downloadsHint') },
      };
    if (id === 'history') return { title: t('library.history'), raw: history, accent: '#1e3a8a', empty: { title: t('library.emptyHistory'), hint: t('library.emptyHistoryHint') } };
    return {
      title: local?.title ?? t('errors.notFound'),
      raw: (local?.trackIds ?? []).map((x) => cache[x]).filter((x): x is TrackSummary => Boolean(x)),
      accent: '#4c1d95',
      empty: { title: t('library.emptyPlaylist'), hint: undefined },
    };
  }, [id, likedIds, likedTracks, cache, history, local, downloadIds, t]);

  const tracks = useVisibleTracks(raw);
  const playingHere = usePlayer((s) => s.source === title && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (status !== 'authed') {
    return (
      <DetailLayout title={title} coverUri={LIKED_COVER} accentColor={accent}>
        <EmptyState icon="lock-closed-outline" title={t('errors.loginRequired')} actionLabel={t('profile.loginCta')} onAction={() => router.push('/login')} />
      </DetailLayout>
    );
  }

  return (
    <DetailLayout
      title={title}
      coverUri={local?.coverUrl ?? tracks[0]?.coverUrl}
      accentColor={accent}
      subtitle={<Text variant="caption">{`${t('library.byYou')} · ${t('library.tracksCount', { count: tracks.length })}`}</Text>}
      actions={
        tracks.length > 0 || local ? (
          <>
            {tracks.length > 0 ? <IconButton icon="shuffle" label={t('common.shufflePlay')} onPress={() => void playTracks(tracks, 0, { source: title, shuffle: true })} /> : null}
            {local ? <IconButton icon="create-outline" label={ta('playlistEdit.edit')} color={colors.textSecondary} onPress={() => router.push(`/playlist/edit/${local.id}`)} testID="edit-playlist" /> : null}
            {id === 'history' ? (
              <IconButton
                icon="trash-outline"
                label={t('library.clearHistory')}
                color={colors.textSecondary}
                onPress={() => {
                  clearHistory();
                  toast({ message: t('toast.historyCleared') });
                }}
              />
            ) : null}
            <View style={styles.flex} />
            {tracks.length > 0 ? <PlayPauseButton playing={playingHere} onPress={() => (playingHere ? void togglePlay() : void playTracks(tracks, 0, { source: title }))} size={56} /> : null}
          </>
        ) : undefined
      }
    >
      {tracks.length === 0 ? (
        <View>
          <EmptyState icon={id === 'liked' ? 'heart-outline' : 'musical-notes-outline'} title={empty.title} hint={empty.hint} />
          <Button title={t('library.findMusic')} kind="secondary" onPress={() => router.navigate('/search')} style={styles.find} />
        </View>
      ) : (
        tracks.map((tr, i) => <TrackRow key={tr.id} track={tr} onPress={() => void playTracks(tracks, i, { source: title })} />)
      )}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  find: { alignSelf: 'center' },
});
