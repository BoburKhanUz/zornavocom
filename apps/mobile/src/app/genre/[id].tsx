import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useGenre } from '@/api/listenerHooks';
import { AlbumCard, ArtistCircle, CollectionCard, HorizontalList } from '@/components/Cards';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { GradientHero } from '@/components/GradientHero';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { EmptyState } from '@/components/ui/StateViews';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';

/** Janr sahifasi (`GET /genres/:id`): top treklar, albomlar, san'atkorlar, pleylistlar. */
export default function GenreScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('listener');
  const { t: tc } = useTranslation();
  const q = useGenre(id);
  const tracks = useVisibleTracks(q.data?.topTracks);
  const playingHere = usePlayer((s) => s.contextId === `genre:${id}` && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const g = q.data;
  const play = (i: number, shuffle = false) =>
    void playTracks(tracks, i, {
      source: g.name,
      playSource: 'other',
      contextId: `genre:${id}`,
      shuffle,
    });
  const empty =
    tracks.length === 0 &&
    g.albums.length === 0 &&
    g.artists.length === 0 &&
    g.playlists.length === 0;

  return (
    <GradientHero
      overline={t('genre.overline')}
      title={g.name}
      gradient={g.colors}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      actions={
        tracks.length > 0 ? (
          <>
            <IconButton
              icon="shuffle"
              label={tc('common.shufflePlay')}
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
      {empty ? <EmptyState icon="musical-notes-outline" title={t('genre.empty')} /> : null}
      {tracks.length > 0 ? <SectionHeader title={t('genre.topTracks')} /> : null}
      {tracks.slice(0, 10).map((tr, i) => (
        <TrackRow key={tr.id} track={tr} number={i + 1} onPress={() => play(i)} />
      ))}
      {g.albums.length > 0 ? (
        <>
          <SectionHeader title={t('genre.albums')} />
          <HorizontalList
            data={g.albums}
            keyOf={(a) => a.id}
            renderItem={(a) => <AlbumCard album={a} />}
          />
        </>
      ) : null}
      {g.artists.length > 0 ? (
        <>
          <SectionHeader title={t('genre.artists')} />
          <HorizontalList
            data={g.artists}
            keyOf={(a) => a.id}
            renderItem={(a) => <ArtistCircle artist={a} />}
          />
        </>
      ) : null}
      {g.playlists.length > 0 ? (
        <>
          <SectionHeader title={t('genre.playlists')} />
          <HorizontalList
            data={g.playlists}
            keyOf={(p) => p.id}
            renderItem={(p) => <CollectionCard c={p} />}
          />
        </>
      ) : null}
    </GradientHero>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
