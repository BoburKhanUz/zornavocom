import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTrack } from '@/api/hooks';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { DetailError } from '@/components/DetailSkeleton';
import { TrackMediaStrip } from '@/components/media/MediaExtras';
import { LyricsView } from '@/components/player/LyricsView';
import { useTrackLike } from '@/components/player/useTrackLike';
import { useFlag } from '@/features/listener/clientConfig';
import { Cover } from '@/components/ui/Cover';
import { AiBadge } from '@/components/ui/AiBadge';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { HeartButton } from '@/components/ui/HeartButton';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { darken } from '@/lib/coverColor';
import { useCoverPalette } from '@/lib/coverPalette';
import { joinArtists } from '@/lib/format';
import { usePlayer } from '@/player';
import { colors, contentColumn } from '@/theme';
import type { TrackDetail } from '@/api/types';
import { PressableScale } from '@/components/ui/PressableScale';
import { CommentsPanel } from '@/social/CommentsPanel';
import { useSocialT } from '@/social/i18n';
import { WaveButton } from '@/oqim/WaveButton';
import { shareTarget } from '@/social/share';

function Header({ track }: { track: TrackDetail }) {
  const { t } = useTranslation();
  const { t: st } = useSocialT();
  const { liked, toggle } = useTrackLike(track);
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === track.id);
  const playing = usePlayer((s) => s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);
  return (
    <View style={styles.headerWrap}>
      <View style={styles.header}>
        <Cover
          uri={track.coverUrl}
          size={56}
          radius={6}
          label={t('a11y.cover', { title: track.title })}
        />
        <View style={styles.headerText}>
          <Text variant="subheading" numberOfLines={2} accessibilityRole="header">
            {track.title}
          </Text>
          <View style={styles.sub}>
            {track.explicit ? <ExplicitBadge /> : null}
            {track.ai ? <AiBadge /> : null}
            <Text variant="caption" numberOfLines={1} style={styles.flex}>
              {joinArtists(track.artists)}
            </Text>
          </View>
        </View>
        <PlayPauseButton
          size={48}
          playing={isCurrent && playing}
          onPress={() =>
            isCurrent ? void togglePlay() : void playTracks([track], 0, { source: track.title })
          }
        />
      </View>
      {/* Amallar alohida qatorda: bitta qatorda nom ustuni 390pt ekranda harfma-harf o'ralib qolardi. */}
      <View style={styles.headerActions}>
        <HeartButton liked={liked} onToggle={toggle} />
        <WaveButton target={{ type: 'track', track }} color={colors.text} />
        <IconButton
          icon="share-social-outline"
          label={st('share')}
          onPress={() => void shareTarget('track', track.id, track.title)}
        />
      </View>
    </View>
  );
}

function Tabs({
  tab,
  onChange,
}: {
  tab: 'lyrics' | 'comments';
  onChange: (t: 'lyrics' | 'comments') => void;
}) {
  const { t } = useTranslation();
  const { t: st } = useSocialT();
  const items = [
    { key: 'lyrics' as const, label: t('player.lyrics') },
    { key: 'comments' as const, label: st('comments') },
  ];
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {items.map((it) => (
        <PressableScale
          key={it.key}
          onPress={() => onChange(it.key)}
          style={[styles.tab, tab === it.key ? styles.tabOn : null]}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === it.key }}
        >
          <Text variant="label" color={tab === it.key ? colors.onAccent : colors.text}>
            {it.label}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** Trek ekrani: qo'shiq matni (joriy trek bo'lsa sinxron) va izohlar (`?comments=1` — bildirishnomadan). */
export default function TrackScreen() {
  const { id, comments } = useLocalSearchParams<{ id: string; comments?: string }>();
  const { t } = useTranslation();
  const [selected, setTab] = useState<'lyrics' | 'comments'>(comments ? 'comments' : 'lyrics');
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const q = useTrack(id);
  const base = useCoverPalette(q.data?.coverUrl).color;
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === id);
  const position = usePlayer((s) => (isCurrent ? s.position : 0));
  const seek = usePlayer((s) => s.seek);
  const lyricsOn = useFlag('listener.lyrics');

  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  // Matn yo'q bo'lsa yorliqlar ham yo'q — faqat izohlar
  const lyrics = lyricsOn ? (q.data?.lyrics ?? null) : null;
  const tab = lyrics ? selected : 'comments';

  return (
    <LinearGradient
      colors={[darken(base, 0.35), darken(base, 0.75), colors.bg]}
      locations={[0, 0.5, 1]}
      style={[styles.root, { paddingTop: insets.top }]}
    >
      <View style={styles.top}>
        <IconButton
          icon="chevron-down"
          label={t('common.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <View style={styles.topTitle}>
          <Text variant="overline" numberOfLines={1}>
            {q.data?.title ?? t('player.lyrics')}
          </Text>
        </View>
        <View style={styles.spacer} />
      </View>
      <View style={[styles.flex, contentColumn]}>
        {q.isPending ? (
          <View style={styles.pad}>
            <Skeleton width="100%" height={56} />
            {[80, 60, 90, 70, 50].map((w, i) => (
              <Skeleton key={i} width={`${w}%`} height={26} style={styles.skLine} />
            ))}
          </View>
        ) : (
          <>
            <Header track={q.data} />
            <TrackMediaStrip trackId={q.data.id} />
            {lyrics ? <Tabs tab={tab} onChange={setTab} /> : null}
            <View style={[styles.flex, { paddingBottom: bottom }]}>
              {tab === 'comments' ? (
                <CommentsPanel trackId={q.data.id} />
              ) : lyrics ? (
                <LyricsView
                  lyrics={lyrics}
                  positionSec={position}
                  active={isCurrent}
                  onSeek={isCurrent ? (s) => void seek(s) : undefined}
                />
              ) : null}
            </View>
          </>
        )}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 },
  topTitle: { flex: 1, alignItems: 'center' },
  spacer: { width: 44 },
  headerWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    marginLeft: -10,
  },
  headerText: { flex: 1, gap: 4 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pad: { paddingHorizontal: 16, gap: 8 },
  skLine: { marginTop: 14 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  tab: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  tabOn: { backgroundColor: colors.accent },
});
