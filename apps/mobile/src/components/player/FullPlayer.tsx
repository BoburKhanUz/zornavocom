import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect } from 'react';
import {
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  Extrapolation,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTrack } from '@/api/hooks';
import { Cover } from '@/components/ui/Cover';
import { AiBadge } from '@/components/ui/AiBadge';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { HeartButton } from '@/components/ui/HeartButton';
import { OqimActions } from '@/oqim/OqimActions';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Marquee } from '@/components/ui/Marquee';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { skipNext } from '@/features/playback';
import { darken, getCoverColor } from '@/lib/coverColor';
import { haptics } from '@/lib/haptics';
import { joinArtists } from '@/lib/format';
import { shareLink } from '@/lib/share';
import { useCurrentTrack, usePlayer } from '@/player';
import { usePlayerUi } from '@/stores/playerUi';
import { useSheet } from '@/stores/sheet';
import { colors, radius } from '@/theme';
import { ArtistAvatar } from './ArtistAvatar';
import { DownloadButton } from './DownloadButton';
import { LyricsButton } from './LyricsButton';
import { LyricsView } from './LyricsView';
import { WaveFromTrackCard } from './WaveFromTrackCard';
import { useFlag } from '@/features/listener/clientConfig';
import { SeekBar } from './SeekBar';
import { useTrackLike } from './useTrackLike';
import { openPremiumUpsell } from '@/stores/freeTier';

/** Rangli fon ustidagi ikkilamchi matn (WCAG AA: >= 4.5:1). */
const ON_TINT = 'rgba(255,255,255,0.74)';
const SPRING = { damping: 22, stiffness: 190, mass: 0.9 };

/**
 * To'liq ekranli pleyer. Mini pleyerdan pastdan yuqoriga ochiladi (reanimated), pastga surib
 * yopiladi. Fon rangi muqovadan olinadi va trek almashganda silliq o'zgaradi.
 */
export function FullPlayer() {
  const { t } = useTranslation();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const expanded = usePlayerUi((s) => s.expanded);
  const setExpanded = usePlayerUi((s) => s.setExpanded);
  const track = useCurrentTrack();
  const status = usePlayer((s) => s.status);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const position = usePlayer((s) => s.position);
  const sleepOn = usePlayer((s) => s.sleepTimerEndsAt !== null || s.sleepAtTrackEnd);
  const source = usePlayer((s) => s.source);
  const { togglePlay, previous, toggleShuffle, cycleRepeat } = usePlayer((s) => s);
  const { liked, toggle } = useTrackLike(track);
  const detail = useTrack(expanded ? track?.id : undefined);
  const openSheet = useSheet((s) => s.open);

  const progress = useSharedValue(0);
  const drag = useSharedValue(0);
  const tint = useSharedValue<string>(colors.surface);

  useEffect(() => {
    progress.value = reduce
      ? withTiming(expanded ? 1 : 0, { duration: 150 })
      : withSpring(expanded ? 1 : 0, SPRING);
    if (expanded) drag.value = 0;
  }, [expanded, progress, drag, reduce]);

  useEffect(() => {
    tint.value = withTiming(darken(getCoverColor(track?.coverUrl), 0.35), { duration: 450 });
  }, [track?.coverUrl, tint]);

  useEffect(() => {
    if (!expanded || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setExpanded(false);
      return true;
    });
    return () => sub.remove();
  }, [expanded, setExpanded]);

  useEffect(() => {
    if (!track && expanded) setExpanded(false);
  }, [track, expanded, setExpanded]);

  const pan = usePanGesture({
    activeOffsetY: 12,
    failOffsetX: [-20, 20],
    onUpdate: (e) => {
      'worklet';
      drag.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 140 || e.velocityY > 900) {
        runOnJS(setExpanded)(false);
      } else {
        drag.set(withSpring(0, SPRING));
      }
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * height + drag.value }],
    borderRadius: interpolate(drag.value, [0, 200], [0, 24], Extrapolation.CLAMP),
  }));
  const tintStyle = useAnimatedStyle(() => ({ backgroundColor: tint.value }));

  const lyricsOn = useFlag('listener.lyrics');
  if (!track) return null;

  // Landshaft (telefon yonboshlab): muqova chapda, boshqaruv o'ngda — balandlik kam
  const landscape = width > height && height < 600;
  const coverSize = landscape
    ? Math.max(120, Math.min(height - insets.top - insets.bottom - 96, width * 0.38))
    : Math.min(width - 48, height * 0.42, 520);
  const repeatIcon = repeat === 'one' ? 'repeat' : 'repeat';
  const lyrics = lyricsOn ? (detail.data?.lyrics ?? null) : null;
  const upNext = queue[index + 1] ?? (repeat === 'all' ? queue[0] : undefined);
  const close = () => setExpanded(false);
  const goArtist = () => {
    const a = track.artists[0];
    if (!a) return;
    close();
    router.push(`/artist/${a.id}`);
  };
  // Pleyerdan boshqa ekranga: avval varaq yopiladi.
  const goTo = (href: string) => {
    close();
    router.push(href);
  };

  const cover = (
    <View
      style={[
        styles.coverWrap,
        { height: coverSize + 24 },
        landscape ? { width: coverSize + 48 } : null,
      ]}
    >
      <View style={styles.coverShadow}>
        <Cover
          uri={track.coverUrl}
          size={coverSize}
          radius={radius.md}
          label={t('a11y.cover', { title: track.title })}
        />
      </View>
    </View>
  );

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.sheet, sheetStyle]}
      pointerEvents={expanded ? 'auto' : 'none'}
      accessibilityViewIsModal={expanded}
      importantForAccessibility={expanded ? 'yes' : 'no-hide-descendants'}
      accessibilityElementsHidden={!expanded}
    >
      <Animated.View style={[StyleSheet.absoluteFill, tintStyle]} />
      <LinearGradient
        colors={['rgba(9,9,11,0)', 'rgba(9,9,11,0.65)', colors.bg]}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Scroll maydoni status bar ostidan boshlanadi: aylantirilganda kontent soat/batareya ostiga kirmaydi. */}
      <ScrollView
        style={{ marginTop: insets.top }}
        contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 32 }}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <GestureDetector gesture={pan}>
          <View>
            <View style={styles.header}>
              <IconButton
                icon="chevron-down"
                label={t('player.minimize')}
                onPress={close}
                size={28}
              />
              <View style={styles.headerCenter}>
                <Text variant="overline" color={ON_TINT} numberOfLines={1}>
                  {t('player.playingFrom')}
                </Text>
                <Text variant="label" numberOfLines={1}>
                  {source ?? t('player.nowPlaying')}
                </Text>
              </View>
              <IconButton
                icon="ellipsis-horizontal"
                testID="full-player-more"
                label={t('a11y.moreOptions', { title: track.title })}
                onPress={() => openSheet({ kind: 'track', track, fromPlayer: true })}
              />
            </View>

            {landscape ? null : cover}
          </View>
        </GestureDetector>

        <View style={landscape ? styles.landRow : undefined}>
          {landscape ? cover : null}
          <View style={[styles.body, landscape ? styles.bodyLand : null]}>
            <View style={styles.titleRow}>
              <ArtistAvatar artists={track.artists} coverUrl={track.coverUrl} onPress={goArtist} />
              <View style={styles.titleCol}>
                <Marquee variant="title">{track.title}</Marquee>
                <View style={styles.artistRow}>
                  {track.explicit ? <ExplicitBadge /> : null}
                  {track.ai ? <AiBadge /> : null}
                  <PressableScale
                    onPress={goArtist}
                    accessibilityRole="link"
                    hitSlop={8}
                    style={styles.artistBtn}
                  >
                    <Text variant="subheading" color={ON_TINT} numberOfLines={1}>
                      {joinArtists(track.artists)}
                    </Text>
                  </PressableScale>
                </View>
              </View>
              <OqimActions />
              <HeartButton liked={liked} onToggle={toggle} size={28} />
            </View>

            <SeekBar />

            <View style={styles.controls}>
              <IconButton
                icon="shuffle"
                label={shuffle ? t('player.shuffleOn') : t('player.shuffleOff')}
                selected={shuffle}
                color={shuffle ? colors.accent : colors.text}
                onPress={() => {
                  haptics.tap();
                  void toggleShuffle();
                }}
              />
              <IconButton
                icon="play-skip-back"
                label={t('player.previous')}
                size={32}
                box={56}
                onPress={() => {
                  haptics.tap();
                  void previous();
                }}
              />
              <PlayPauseButton
                playing={status === 'playing'}
                loading={status === 'loading'}
                onPress={() => {
                  haptics.light();
                  void togglePlay();
                }}
                size={72}
              />
              <IconButton
                icon="play-skip-forward"
                label={t('player.next')}
                size={32}
                box={56}
                onPress={() => {
                  haptics.tap();
                  void skipNext();
                }}
              />
              <View>
                <IconButton
                  icon={repeatIcon}
                  label={
                    repeat === 'off'
                      ? t('player.repeatOff')
                      : repeat === 'all'
                        ? t('player.repeatAll')
                        : t('player.repeatOne')
                  }
                  selected={repeat !== 'off'}
                  color={repeat === 'off' ? colors.text : colors.accent}
                  onPress={() => {
                    haptics.tap();
                    void cycleRepeat();
                  }}
                />
                {repeat === 'one' ? (
                  <View style={styles.repeatOne} pointerEvents="none">
                    <Text
                      variant="overline"
                      color={colors.onAccent}
                      style={styles.repeatOneText}
                      maxFontSizeMultiplier={1}
                    >
                      1
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.secondary}>
              <LyricsButton
                enabled={lyricsOn}
                hasLyrics={Boolean(lyrics)}
                color={ON_TINT}
                onPress={() => goTo(`/track/${track.id}`)}
              />
              <DownloadButton
                track={track}
                color={ON_TINT}
                onRequirePremium={() => openPremiumUpsell('offline')}
              />
              <IconButton
                icon={sleepOn ? 'moon' : 'moon-outline'}
                label={t('player.sleepTimer')}
                color={sleepOn ? colors.accent : ON_TINT}
                size={22}
                onPress={() => openSheet({ kind: 'sleep' })}
              />
              <IconButton
                icon="share-outline"
                label={t('common.share')}
                color={ON_TINT}
                size={22}
                onPress={() =>
                  void shareLink(
                    `/track/${track.id}`,
                    `${track.title} — ${joinArtists(track.artists)}`,
                  )
                }
              />
              <IconButton
                icon="list"
                testID="full-player-queue"
                label={t('player.openQueue')}
                color={ON_TINT}
                size={24}
                onPress={() => openSheet({ kind: 'queue' })}
              />
            </View>

            {lyrics ? (
              <PressableScale
                style={[styles.lyricsCard]}
                scaleTo={0.99}
                accessibilityLabel={t('player.lyrics')}
                onPress={() => {
                  close();
                  router.push(`/track/${track.id}`);
                }}
              >
                <Text variant="overline" color={colors.text} style={styles.lyricsTitle}>
                  {t('player.lyrics')}
                </Text>
                {/* Karta — bitta tugma (to'liq matnga o'tish); qatorlar bu yerda surilmaydi (tugma ichida tugma bo'lmasligi uchun). */}
                <LyricsView lyrics={lyrics} positionSec={position} compact active />
              </PressableScale>
            ) : upNext ? (
              <PressableScale
                style={styles.lyricsCard}
                scaleTo={0.99}
                onPress={() => openSheet({ kind: 'queue' })}
                accessibilityLabel={`${t('player.nextUp')}: ${upNext.title}, ${joinArtists(upNext.artists)}`}
              >
                <Text variant="overline" color={colors.text}>
                  {t('player.nextUp')}
                </Text>
                <View style={styles.upNextRow}>
                  <Cover uri={upNext.coverUrl} size={48} radius={6} />
                  <View style={styles.titleCol}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {upNext.title}
                    </Text>
                    <Text variant="caption" color={ON_TINT} numberOfLines={1}>
                      {joinArtists(upNext.artists)}
                    </Text>
                  </View>
                  <Icon name="chevron-forward" size={18} color={ON_TINT} />
                </View>
              </PressableScale>
            ) : null}

            <WaveFromTrackCard
              track={track}
              onRequireLogin={() => goTo('/login')}
              onRequirePremium={() => goTo('/premium')}
            />
          </View>
        </View>
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.bg, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 56 },
  headerCenter: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 8 },
  coverWrap: { alignItems: 'center', justifyContent: 'center' },
  coverShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 16,
    borderRadius: radius.md,
  },
  body: { paddingHorizontal: 24, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
  landRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16 },
  bodyLand: { flex: 1, width: undefined, alignSelf: 'auto' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  titleCol: { flex: 1, gap: 4 },
  artistRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  artistBtn: { flexShrink: 1, minHeight: 28, justifyContent: 'center' },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  repeatOne: {
    position: 'absolute',
    right: 8,
    top: 8,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatOneText: { fontSize: 9, lineHeight: 11, letterSpacing: 0 },
  secondary: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  lyricsCard: {
    marginTop: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: radius.lg,
    padding: 18,
    gap: 8,
  },
  lyricsTitle: { marginBottom: 4 },
  upNextRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
