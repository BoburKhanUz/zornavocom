import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ActionsEnd, DetailLayout } from '@/components/DetailLayout';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';
import { useSharedPlaylist } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';

/** Havola (token) orqali ulashilgan yopiq pleylist — faqat ko'rish va tinglash. */
export default function SharedPlaylistScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useTranslation();
  const { t: st } = useSocialT();
  const q = useSharedPlaylist(token);
  const tracks = useVisibleTracks(q.data?.tracks);
  const playingHere = usePlayer((s) => s.source === q.data?.title && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;

  return (
    <DetailLayout
      title={p.title}
      coverUri={p.coverUrl ?? tracks[0]?.coverUrl}
      overline={st('sharedPlaylist')}
      subtitle={
        <>
          {p.description ? <Text variant="body">{p.description}</Text> : null}
          {p.owner ? (
            <PressableScale
              onPress={() => router.push(`/user/${p.owner!.id}`)}
              accessibilityRole="link"
              style={styles.owner}
              hitSlop={8}
            >
              <Text variant="bodyStrong">{p.owner.displayName}</Text>
            </PressableScale>
          ) : null}
          <Text variant="caption">{t('common.tracksCount', { count: tracks.length })}</Text>
        </>
      }
      actions={
        <>
          <IconButton
            icon="shuffle"
            label={t('common.shufflePlay')}
            onPress={() => void playTracks(tracks, 0, { source: p.title, shuffle: true })}
          />
          <ActionsEnd>
            <PlayPauseButton
              playing={playingHere}
              onPress={() =>
                playingHere ? void togglePlay() : void playTracks(tracks, 0, { source: p.title })
              }
              size={56}
            />
          </ActionsEnd>
        </>
      }
    >
      {tracks.map((tr, i) => (
        <TrackRow
          key={tr.id}
          track={tr}
          onPress={() => void playTracks(tracks, i, { source: p.title })}
        />
      ))}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  owner: { alignSelf: 'flex-start', minHeight: 28, justifyContent: 'center' },
});
