import { haptics } from '@/lib/haptics';
import { reportHref } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useArtist } from '@/api/hooks';
import { AlbumCard, HorizontalList } from '@/components/Cards';
import { ActionsEnd, DetailLayout } from '@/components/DetailLayout';
import { ArtistMediaExtras } from '@/components/media/MediaExtras';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { TrackRow } from '@/components/TrackRow';
import { Button } from '@/components/ui/Button';
import { AiBadge } from '@/components/ui/AiBadge';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { formatCount } from '@/lib/format';
import { WaveButton } from '@/oqim/WaveButton';
import { shareTarget } from '@/social/share';
import { usePlayer } from '@/player';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';
import { PresaleEntryBanner } from '@/presale/entry';

export default function ArtistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { t: ta } = useAccountT();
  const q = useArtist(id);
  const tracks = useVisibleTracks(q.data?.topTracks);
  const [showAll, setShowAll] = useState(false);
  const followedLocal = useLibrary((s) => s.followedArtistIds.includes(id));
  const toggleFollow = useLibrary((s) => s.toggleFollow);
  const status = useAuth((s) => s.status);
  const playingHere = usePlayer((s) => s.source === q.data?.name && s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);
  const [expandedBio, setExpandedBio] = useState(false);

  // Server holatini lokal (optimistik) holatga bir marta ko'chiramiz.
  const serverFollowing = q.data?.following;
  useEffect(() => {
    if (serverFollowing === undefined) return;
    useLibrary.setState((s) => ({
      followedArtistIds: serverFollowing
        ? Array.from(new Set([...s.followedArtistIds, id]))
        : s.followedArtistIds.filter((x) => x !== id),
    }));
  }, [serverFollowing, id]);

  if (q.isPending) return <DetailSkeleton round />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const following = followedLocal;

  const onFollow = () => {
    if (status !== 'authed') {
      router.push('/login');
      return;
    }
    haptics.light();
    toggleFollow(a.id)
      .then((on) =>
        toast({
          message: on
            ? t('toast.followed', { name: a.name })
            : t('toast.unfollowed', { name: a.name }),
          actionLabel: t('common.undo'),
          onAction: () => void toggleFollow(a.id),
        }),
      )
      .catch(() => toast({ message: t('errors.generic'), tone: 'error' }));
  };

  const visible = showAll ? tracks : tracks.slice(0, 5);

  return (
    <DetailLayout
      title={a.name}
      coverUri={a.avatarUrl}
      round
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      subtitle={
        <>
          <View style={styles.subRow}>
            {a.verified ? (
              <Icon
                name="checkmark-circle"
                size={16}
                color={colors.accent}
                accessibilityLabel={t('common.verified')}
              />
            ) : null}
            {a.ai ? <AiBadge kind="artist" /> : null}
            <Text variant="caption">
              {t('artist.monthlyListeners', {
                value: formatCount(a.monthlyListeners, i18n.language),
              })}
            </Text>
          </View>
          {/* Obuna tugmasi alohida qatorda: amallar qatori 360pt ekranda sig'masdi (ijro tugmasi chetdan chiqib ketardi). */}
          <View style={styles.followRow}>
            <Button
              title={following ? t('artist.following') : t('artist.follow')}
              kind="secondary"
              size="sm"
              onPress={onFollow}
              icon={following ? 'checkmark' : undefined}
            />
          </View>
        </>
      }
      actions={
        <>
          <WaveButton target={{ type: 'artist', id: a.id, title: a.name }} />
          <IconButton
            icon="share-outline"
            label={t('common.share')}
            color={colors.textSecondary}
            onPress={() => void shareTarget('artist', a.id, a.name)}
          />
          <IconButton
            icon="flag-outline"
            label={ta('report.action')}
            color={colors.textSecondary}
            onPress={() => router.push(reportHref('artist', a.id, a.name))}
          />
          <ActionsEnd>
            <IconButton
              icon="shuffle"
              label={t('common.shufflePlay')}
              onPress={() =>
                void playTracks(tracks, 0, {
                  source: a.name,
                  playSource: 'artist',
                  contextId: a.id,
                  shuffle: true,
                })
              }
            />
            <PlayPauseButton
              playing={playingHere}
              onPress={() =>
                playingHere
                  ? void togglePlay()
                  : void playTracks(tracks, 0, {
                      source: a.name,
                      playSource: 'artist',
                      contextId: a.id,
                    })
              }
              size={56}
            />
          </ActionsEnd>
        </>
      }
    >
      <PresaleEntryBanner artistId={a.id} />
      <SectionHeader title={t('artist.popular')} />
      {visible.map((tr, i) => (
        <TrackRow
          key={tr.id}
          track={tr}
          number={i + 1}
          onPress={() =>
            void playTracks(tracks, i, { source: a.name, playSource: 'artist', contextId: a.id })
          }
        />
      ))}
      {tracks.length > 5 ? (
        <Button
          title={showAll ? t('common.close') : t('common.seeAll')}
          kind="ghost"
          size="sm"
          onPress={() => setShowAll((v) => !v)}
          style={styles.more}
        />
      ) : null}

      {a.albums.length > 0 ? (
        <>
          <SectionHeader title={t('artist.discography')} />
          <HorizontalList
            data={a.albums}
            keyOf={(al) => al.id}
            renderItem={(al) => <AlbumCard album={al} />}
          />
        </>
      ) : null}

      <ArtistMediaExtras artistId={a.id} />

      {a.bio ? (
        <>
          <SectionHeader title={t('artist.about')} />
          <PressableScale
            style={styles.bio}
            onPress={() => setExpandedBio((v) => !v)}
            scaleTo={0.99}
            accessibilityRole="button"
            accessibilityState={{ expanded: expandedBio }}
          >
            <Text variant="bodyStrong">
              {t('artist.followers', { value: formatCount(a.followers, i18n.language) })}
            </Text>
            <Text variant="body" numberOfLines={expandedBio ? undefined : 3}>
              {a.bio}
            </Text>
          </PressableScale>
        </>
      ) : null}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  followRow: { flexDirection: 'row', marginTop: 6 },
  more: { alignSelf: 'center', marginTop: 4 },
  bio: {
    marginHorizontal: 16,
    padding: 18,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    gap: 8,
  },
});
