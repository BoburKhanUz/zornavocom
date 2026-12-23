import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { HorizontalList } from '@/components/Cards';
import { DetailLayout } from '@/components/DetailLayout';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';
import { PlaylistTile } from '@/social/components';
import { useMood } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';

/** Kayfiyat sahifasi: treklar va shu kayfiyatdagi pleylistlar. */
export default function MoodScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { t: st } = useSocialT();
  const q = useMood(id);
  const tracks = useVisibleTracks(q.data?.tracks);
  const playingHere = usePlayer((s) => s.source === q.data?.name && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const m = q.data;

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
            <IconButton icon="shuffle" label={t('common.shufflePlay')} onPress={() => void playTracks(tracks, 0, { source: m.name, shuffle: true })} />
            <View style={styles.flex} />
            <PlayPauseButton playing={playingHere} onPress={() => (playingHere ? void togglePlay() : void playTracks(tracks, 0, { source: m.name }))} size={56} />
          </>
        ) : undefined
      }
    >
      {m.playlists.length > 0 ? (
        <>
          <SectionHeader title={st('moodPlaylists')} />
          <HorizontalList data={m.playlists} keyOf={(p) => p.id} renderItem={(p) => <PlaylistTile p={p} size={140} />} />
          <View style={styles.gap} />
        </>
      ) : null}
      {tracks.map((tr, i) => (
        <TrackRow key={tr.id} track={tr} onPress={() => void playTracks(tracks, i, { source: m.name })} />
      ))}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { height: 16 },
});
