import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { HorizontalList } from '@/components/Cards';
import { DetailLayout } from '@/components/DetailLayout';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { StackScreen } from '@/components/StackScreen';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useFlag } from '@/features/listener/clientConfig';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';
import { PlaylistTile } from '@/social/components';
import { useMood } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';

/** Kayfiyat sahifasi (`GET /moods/:id`): shu kayfiyatdagi pleylistlar va treklar. `listener.moods` bayrog'i bilan boshqariladi. */
export default function MoodScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { t: lt } = useTranslation('listener');
  const { t: st } = useSocialT();
  const enabled = useFlag('listener.moods');
  const q = useMood(id, enabled);
  const tracks = useVisibleTracks(q.data?.tracks);
  const playingHere = usePlayer((s) => s.contextId === `mood:${id}` && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (!enabled)
    return (
      <StackScreen title={lt('mood.title')}>
        <EmptyState icon="happy-outline" title={lt('mood.unavailable')} />
      </StackScreen>
    );
  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const m = q.data;
  const play = (i: number, shuffle = false) =>
    void playTracks(tracks, i, {
      source: m.name,
      playSource: 'recommendation',
      contextId: `mood:${id}`,
      shuffle,
    });

  return (
    <DetailLayout
      title={m.name}
      coverUri={tracks[0]?.coverUrl}
      accentColor={m.colors[0]}
      overline={st('moodLabel')}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      subtitle={<Text variant="caption">{t('common.tracksCount', { count: tracks.length })}</Text>}
      actions={
        tracks.length > 0 ? (
          <>
            <IconButton
              icon="shuffle"
              label={t('common.shufflePlay')}
              onPress={() => play(0, true)}
            />
            <View style={styles.flex} />
            <PlayPauseButton
              playing={playingHere}
              onPress={() => (playingHere ? void togglePlay() : play(0))}
              size={56}
            />
          </>
        ) : undefined
      }
    >
      {tracks.length === 0 && m.playlists.length === 0 ? (
        <EmptyState icon="happy-outline" title={lt('mood.empty')} />
      ) : null}
      {m.playlists.length > 0 ? (
        <>
          <SectionHeader title={st('moodPlaylists')} />
          <HorizontalList
            data={m.playlists}
            keyOf={(p) => p.id}
            renderItem={(p) => <PlaylistTile p={p} size={140} />}
          />
          <View style={styles.gap} />
        </>
      ) : null}
      {tracks.length > 0 && m.playlists.length > 0 ? (
        <SectionHeader title={lt('mood.tracks')} />
      ) : null}
      {tracks.map((tr, i) => (
        <TrackRow key={tr.id} track={tr} onPress={() => play(i)} />
      ))}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { height: 16 },
});
