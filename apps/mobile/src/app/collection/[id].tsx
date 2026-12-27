import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useCollection } from '@/api/hooks';
import { ActionsEnd, DetailLayout } from '@/components/DetailLayout';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { ToggleChip } from '@/social/components';
import { useFollowPlaylist, useFollowedPlaylists } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';
import { shareTarget } from '@/social/share';
import { useAuth } from '@/stores/auth';
import { usePlayer } from '@/player';
import { colors } from '@/theme';
import { ShuffleOnlyHint } from '@/components/premium/FreeTierBanners';

export default function CollectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const q = useCollection(id);
  const tracks = useVisibleTracks(q.data?.tracks);
  const playingHere = usePlayer((s) => s.source === q.data?.title && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);
  const { t: st } = useSocialT();
  const me = useAuth((s) => s.user?.id ?? null);
  const authed = useAuth((s) => s.status === 'authed');
  const followed = useFollowedPlaylists();
  const follow = useFollowPlaylist(id);
  const isFollowed = follow.isPending
    ? Boolean(follow.variables)
    : (followed.data?.some((p) => p.id === id) ?? q.data?.followed ?? false);

  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const hidden = (c.tracks.length ?? 0) - tracks.length;

  return (
    <DetailLayout
      title={c.title}
      coverUri={c.coverUrl}
      overline={c.editorial ? 'ZoʻrNavo' : (c.owner?.displayName ?? 'ZoʻrNavo')}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      subtitle={
        <>
          {c.description ? <Text variant="body">{c.description}</Text> : null}
          <Text variant="caption">{t('common.tracksCount', { count: tracks.length })}</Text>
        </>
      }
      actions={
        <>
          <IconButton
            icon="shuffle"
            label={t('common.shufflePlay')}
            onPress={() =>
              void playTracks(tracks, 0, {
                source: c.title,
                playSource: 'playlist',
                contextId: c.id,
                shuffle: true,
              })
            }
          />
          {c.isPublic && c.owner?.id !== me ? (
            <ToggleChip
              on={isFollowed}
              busy={follow.isPending}
              labelOn={st('saved')}
              labelOff={st('save')}
              icon={{ on: 'checkmark-circle', off: 'add-circle-outline' }}
              onPress={() => (authed ? follow.mutate(!isFollowed) : router.push('/login'))}
            />
          ) : null}
          <IconButton
            icon="share-outline"
            label={t('common.share')}
            color={colors.textSecondary}
            onPress={() => void shareTarget('playlist', c.id, c.title)}
          />
          <ActionsEnd>
            <PlayPauseButton
              playing={playingHere}
              onPress={() =>
                playingHere
                  ? void togglePlay()
                  : void playTracks(tracks, 0, {
                      source: c.title,
                      playSource: 'playlist',
                      contextId: c.id,
                    })
              }
              size={56}
            />
          </ActionsEnd>
        </>
      }
    >
      {tracks.length > 0 ? <ShuffleOnlyHint style={styles.shuffleHint} /> : null}
      {tracks.map((tr, i) => (
        <TrackRow
          key={tr.id}
          track={tr}
          onPress={() =>
            void playTracks(tracks, i, { source: c.title, playSource: 'playlist', contextId: c.id })
          }
        />
      ))}
      {hidden > 0 ? (
        <Text variant="caption" style={styles.note}>
          {t('player.explicitHidden')}
        </Text>
      ) : null}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  shuffleHint: { marginHorizontal: 16, marginBottom: 8 },
  flex: { flex: 1 },
  note: { paddingHorizontal: 16, marginTop: 12 },
});
