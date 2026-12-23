import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useMood } from '@/api/listenerHooks';
import { CollectionCard, HorizontalList } from '@/components/Cards';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { GradientHero } from '@/components/GradientHero';
import { StackScreen } from '@/components/StackScreen';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { EmptyState } from '@/components/ui/StateViews';
import { useFlag } from '@/features/listener/clientConfig';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';

/** Kayfiyat sahifasi (`GET /moods/:id`): pleylistlar va treklar. */
export default function MoodScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('listener');
  const { t: tc } = useTranslation();
  const enabled = useFlag('listener.moods');
  const q = useMood(id, enabled);
  const tracks = useVisibleTracks(q.data?.tracks);
  const playingHere = usePlayer((s) => s.contextId === `mood:${id}` && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (!enabled)
    return (
      <StackScreen title={t('mood.title')}>
        <EmptyState icon="happy-outline" title={t('mood.unavailable')} />
      </StackScreen>
    );
  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const m = q.data;
  const play = (i: number, shuffle = false) => void playTracks(tracks, i, { source: m.name, playSource: 'recommendation', contextId: `mood:${id}`, shuffle });

  return (
    <GradientHero
      overline={t('mood.overline')}
      title={m.name}
      gradient={m.colors}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      actions={
        tracks.length > 0 ? (
          <>
            <IconButton icon="shuffle" label={tc('common.shufflePlay')} onPress={() => play(0, true)} />
            <View style={styles.flex} />
            <PlayPauseButton playing={playingHere} onPress={() => (playingHere ? void togglePlay() : play(0))} size={56} />
          </>
        ) : undefined
      }
    >
      {tracks.length === 0 && m.playlists.length === 0 ? <EmptyState icon="happy-outline" title={t('mood.empty')} /> : null}
      {m.playlists.length > 0 ? (
        <>
          <SectionHeader title={t('mood.playlists')} />
          <HorizontalList data={m.playlists} keyOf={(p) => p.id} renderItem={(p) => <CollectionCard c={p} />} />
        </>
      ) : null}
      {tracks.length > 0 ? <SectionHeader title={t('mood.tracks')} /> : null}
      {tracks.map((tr, i) => (
        <TrackRow key={tr.id} track={tr} onPress={() => play(i)} />
      ))}
    </GradientHero>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
