import { reportHref } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAlbum } from '@/api/hooks';
import { ActionsEnd, DetailLayout } from '@/components/DetailLayout';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { TrackRowSkeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { formatDuration, joinArtists } from '@/lib/format';
import { usePlayer } from '@/player';
import { colors } from '@/theme';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { ToggleChip } from '@/social/components';
import { useSaveAlbum, useSavedAlbums } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';
import { shareTarget } from '@/social/share';
import { WaveChip } from '@/oqim/WaveButton';
import { useAuth } from '@/stores/auth';
import { ShuffleOnlyHint } from '@/components/premium/FreeTierBanners';
import { PresaleEntryBanner } from '@/presale/entry';

export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { t: ta } = useAccountT();
  const q = useAlbum(id);
  const tracks = useVisibleTracks(q.data?.tracks);
  const source = q.data?.title ?? null;
  const playingHere = usePlayer((s) => s.source === source && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);
  const { t: st } = useSocialT();
  const authed = useAuth((s) => s.status === 'authed');
  const saved = useSavedAlbums();
  const save = useSaveAlbum(id);
  const isSaved = save.isPending
    ? Boolean(save.variables)
    : (saved.data?.some((x) => x.id === id) ?? false);

  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const year = a.releaseDate?.slice(0, 4) ?? '';
  const artist = a.artists[0];

  return (
    <DetailLayout
      title={a.title}
      coverUri={a.coverUrl}
      overline={t('album.meta', { type: t(`album.type_${a.type}`), year })}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      subtitle={
        <>
          {artist ? (
            <PressableScale
              onPress={() => router.push(`/artist/${artist.id}`)}
              accessibilityRole="link"
              hitSlop={8}
              style={styles.artist}
            >
              <Text variant="bodyStrong">{joinArtists(a.artists)}</Text>
            </PressableScale>
          ) : null}
          <Text variant="caption">
            {t('album.summary', {
              tracks: t('common.tracksCount', { count: a.tracks.length }),
              duration: formatDuration(a.totalDurationSec),
            })}
          </Text>
          {/* "Albomdan to'lqin" alohida qatorda: amallar qatori 390pt ekranda yana bitta ikonka sig'dirmaydi. */}
          <View style={styles.waveRow}>
            <WaveChip target={{ type: 'album', id: a.id, title: a.title }} />
          </View>
        </>
      }
      actions={
        <>
          <IconButton
            icon="shuffle"
            label={t('common.shufflePlay')}
            onPress={() =>
              void playTracks(tracks, 0, {
                source: a.title,
                playSource: 'album',
                contextId: a.id,
                shuffle: true,
              })
            }
          />
          <ToggleChip
            on={isSaved}
            busy={save.isPending}
            labelOn={st('saved')}
            labelOff={st('save')}
            icon={{ on: 'checkmark-circle', off: 'add-circle-outline' }}
            onPress={() => (authed ? save.mutate(!isSaved) : router.push('/login'))}
          />
          <IconButton
            icon="share-outline"
            label={t('common.share')}
            color={colors.textSecondary}
            onPress={() => void shareTarget('album', a.id, a.title)}
          />
          <IconButton
            icon="flag-outline"
            label={ta('report.action')}
            color={colors.textSecondary}
            onPress={() => router.push(reportHref('album', a.id, a.title))}
          />
          <ActionsEnd>
            <PlayPauseButton
              testID="detail-play"
              playing={playingHere}
              onPress={() =>
                playingHere
                  ? void togglePlay()
                  : void playTracks(tracks, 0, {
                      source: a.title,
                      playSource: 'album',
                      contextId: a.id,
                    })
              }
              size={56}
            />
          </ActionsEnd>
        </>
      }
    >
      <PresaleEntryBanner albumId={a.id} />
      {q.isRefetching && tracks.length === 0 ? <TrackRowSkeleton /> : null}
      {tracks.length > 0 ? <ShuffleOnlyHint style={styles.shuffleHint} /> : null}
      {tracks.map((tr, i) => (
        <TrackRow
          key={tr.id}
          track={tr}
          number={i + 1}
          showCover={false}
          showDuration
          onPress={() =>
            void playTracks(tracks, i, { source: a.title, playSource: 'album', contextId: a.id })
          }
        />
      ))}
      {a.label ? (
        <Text variant="caption" style={styles.label}>
          ℗ {year} {a.label}
        </Text>
      ) : null}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shuffleHint: { marginHorizontal: 16, marginBottom: 8 },
  artist: { alignSelf: 'flex-start', minHeight: 28, justifyContent: 'center' },
  label: { paddingHorizontal: 16, marginTop: 16 },
  waveRow: { flexDirection: 'row', marginTop: 6 },
});
