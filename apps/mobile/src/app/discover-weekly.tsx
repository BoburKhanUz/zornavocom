import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActionsEnd, DetailLayout } from '@/components/DetailLayout';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { TrackRow } from '@/components/TrackRow';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { usePlayer } from '@/player';
import { useDiscoverWeekly } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';
import { personalRecsOn, useAuth } from '@/stores/auth';

/** "Haftalik kashfiyot" — har hafta yangilanadigan shaxsiy pleylist. */
export default function DiscoverWeeklyScreen() {
  const { t } = useTranslation();
  const { t: st } = useSocialT();
  const authed = useAuth((s) => s.status === 'authed');
  const personal = useAuth((s) => personalRecsOn(s.user));
  const q = useDiscoverWeekly();
  const tracks = useVisibleTracks(q.data?.tracks);
  const title = st('discoverWeekly');
  const playingHere = usePlayer((s) => s.source === title && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);

  if (!authed) {
    return (
      <DetailLayout title={title} coverUri={null} accentColor="#312e81">
        <EmptyState
          icon="lock-closed-outline"
          title={t('errors.loginRequired')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </DetailLayout>
    );
  }
  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <DetailLayout
      title={title}
      coverUri={q.data.coverUrl ?? tracks[0]?.coverUrl}
      accentColor="#312e81"
      overline={personal ? st('madeForYou') : undefined}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      subtitle={
        <>
          <Text variant="body">{personal ? st('discoverWeeklyHint') : q.data.description}</Text>
          <Text variant="caption">{t('common.tracksCount', { count: tracks.length })}</Text>
        </>
      }
      actions={
        <>
          <IconButton
            icon="shuffle"
            label={t('common.shufflePlay')}
            onPress={() => void playTracks(tracks, 0, { source: title, shuffle: true })}
          />
          <ActionsEnd>
            <PlayPauseButton
              playing={playingHere}
              onPress={() =>
                playingHere ? void togglePlay() : void playTracks(tracks, 0, { source: title })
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
          onPress={() => void playTracks(tracks, i, { source: title })}
        />
      ))}
    </DetailLayout>
  );
}
