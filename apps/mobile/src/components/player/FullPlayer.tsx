import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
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
  FadeIn,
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
import { AiBadge } from '@/components/ui/AiBadge';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { HeartButton } from '@/components/ui/HeartButton';
import { DislikeButton } from '@/oqim/OqimActions';
import { useCurrentWave } from '@/oqim/waveRuntime';
import { IconButton } from '@/components/ui/IconButton';
import { Marquee } from '@/components/ui/Marquee';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { skipNext } from '@/features/playback';
import { darken } from '@/lib/coverColor';
import { useCoverPalette } from '@/lib/coverPalette';
import { haptics } from '@/lib/haptics';
import { joinArtists } from '@/lib/format';
import { shareLink } from '@/lib/share';
import { useCurrentTrack, usePlayer } from '@/player';
import { usePlayerUi } from '@/stores/playerUi';
import { useSheet } from '@/stores/sheet';
import { colors, HIT } from '@/theme';
import { ArtistAvatar } from './ArtistAvatar';
import { CoverCarousel } from './CoverCarousel';
import { DownloadButton } from './DownloadButton';
import { LyricsButton } from './LyricsButton';
import { WaveFromTrackCard } from './WaveFromTrackCard';
import { useFlag } from '@/features/listener/clientConfig';
import { playerSource } from './playerSource';
import { SeekBar } from './SeekBar';
import { useTrackLike } from './useTrackLike';
import { openPremiumUpsell } from '@/stores/freeTier';

/** Rangli fon ustidagi ikkilamchi matn (WCAG AA: >= 4.5:1). */
const ON_TINT = 'rgba(255,255,255,0.74)';
const SPRING = { damping: 22, stiffness: 190, mass: 0.9 };
/** Past ekranda ham muqova shundan kichraymaydi. */
const COVER_MIN = 132;

/**
 * To'liq ekranli pleyer. Mini pleyerdan pastdan yuqoriga ochiladi (reanimated), pastga surib
 * yopiladi. Fon rangi muqovadan olinadi va trek almashganda silliq o'zgaradi. Hammasi bitta ekranga sig'adi: muqova
 * qolgan joyni egallaydi; faqat juda past ekran yoki katta shriftda (sig'masa) surish yoqiladi.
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
  const sleepOn = usePlayer((s) => s.sleepTimerEndsAt !== null || s.sleepAtTrackEnd);
  const source = usePlayer((s) => s.source);
  const playSource = usePlayer((s) => s.playSource);
  const wave = useCurrentWave();
  const { togglePlay, previous, toggleShuffle, cycleRepeat } = usePlayer((s) => s);
  const { liked, toggle } = useTrackLike(track);
  const detail = useTrack(expanded ? track?.id : undefined);
  const openSheet = useSheet((s) => s.open);

  const [area, setArea] = useState(0); // muqovaga qolgan balandlik
  const [view, setView] = useState(0);
  const [content, setContent] = useState(0);
  const progress = useSharedValue(0);
  const drag = useSharedValue(0);
  const tint = useSharedValue<string>(colors.surface);

  useEffect(() => {
    progress.value = reduce
      ? withTiming(expanded ? 1 : 0, { duration: 150 })
      : withSpring(expanded ? 1 : 0, SPRING);
    if (expanded) drag.value = 0;
  }, [expanded, progress, drag, reduce]);

  const { color: coverColor, settled } = useCoverPalette(track?.coverUrl);
  useEffect(() => {
    // Rang hisoblanguncha oldingi fon turadi — noto'g'ri rang bir lahza chaqnab ketmaydi.
    if (settled) tint.value = withTiming(darken(coverColor, 0.35), { duration: 450 });
  }, [coverColor, settled, tint]);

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
    : Math.max(COVER_MIN, Math.min(width - 48, area ? area - 16 : height * 0.36, 520));
  const hasLyrics = lyricsOn && Boolean(detail.data?.lyrics);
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

  const from = playerSource({
    waveSeed: wave?.seed ?? null,
    playSource,
    source,
    trackTitle: track.title,
  });
  // 320 pt kenglikda matnli trekda oltita tugma sig'maydi — ulashish trek menyusida ("⋯") ham bor.
  const shareFits = !hasLyrics || width >= 352;
  const cover = <CoverCarousel size={coverSize} width={landscape ? coverSize + 48 : width} />;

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
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: 4,
          paddingBottom: Math.max(insets.bottom, 8) + 12,
        }}
        showsVerticalScrollIndicator={false}
        bounces={false}
        scrollEnabled={content > view + 1}
        onLayout={(e) => setView(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => setContent(h)}
        testID="full-player-scroll"
      >
        <GestureDetector gesture={pan}>
          <View style={landscape ? undefined : styles.top}>
            <View style={styles.header}>
              <IconButton
                icon="chevron-down"
                label={t('player.minimize')}
                onPress={close}
                size={28}
              />
              <View style={styles.headerCenter}>
                {from.kind ? (
                  <Text variant="caption" color={ON_TINT} numberOfLines={1} testID="player-source">
                    {t(from.kind)}
                  </Text>
                ) : null}
                <Text variant="label" numberOfLines={1}>
                  {from.title ?? t('player.nowPlaying')}
                </Text>
              </View>
              <IconButton
                icon="list"
                testID="full-player-queue"
                label={t('player.openQueue')}
                onPress={() => openSheet({ kind: 'queue' })}
              />
            </View>

            {landscape ? null : (
              <View
                style={styles.coverArea}
                onLayout={(e) => setArea(Math.floor(e.nativeEvent.layout.height))}
              >
                {cover}
              </View>
            )}
          </View>
        </GestureDetector>

        <View style={landscape ? styles.landRow : undefined}>
          {landscape ? <View style={{ width: coverSize + 48 }}>{cover}</View> : null}
          <View style={[styles.body, landscape ? styles.bodyLand : null]}>
            <View style={styles.titleRow}>
              <ArtistAvatar artists={track.artists} coverUrl={track.coverUrl} onPress={goArtist} />
              <Animated.View
                key={track.id}
                entering={reduce ? undefined : FadeIn.duration(260)}
                style={styles.titleCol}
              >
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
              </Animated.View>
              <View style={styles.titleActions}>
                <IconButton
                  icon="ellipsis-horizontal"
                  testID="full-player-more"
                  label={t('a11y.moreOptions', { title: track.title })}
                  color={ON_TINT}
                  onPress={() => openSheet({ kind: 'track', track, fromPlayer: true })}
                />
              </View>
            </View>

            <SeekBar />

            <View style={styles.controls}>
              <DislikeButton trackId={track.id} />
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
              <HeartButton liked={liked} onToggle={toggle} size={28} />
            </View>

            <View style={styles.pills}>
              <View style={styles.pillSlot}>
                <IconButton
                  icon="repeat"
                  label={
                    repeat === 'off'
                      ? t('player.repeatOff')
                      : repeat === 'all'
                        ? t('player.repeatAll')
                        : t('player.repeatOne')
                  }
                  selected={repeat !== 'off'}
                  color={repeat === 'off' ? ON_TINT : colors.accent}
                  size={22}
                  style={[styles.pill, styles.pillFill]}
                  onPress={() => {
                    haptics.tap();
                    void cycleRepeat();
                  }}
                />
                {repeat === 'one' ? (
                  <View style={styles.repeatOneWrap} pointerEvents="none">
                    <View style={styles.repeatOne}>
                      <Text
                        variant="overline"
                        color={colors.onAccent}
                        style={styles.repeatOneText}
                        maxFontSizeMultiplier={1}
                      >
                        1
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
              <DownloadButton
                track={track}
                color={ON_TINT}
                onRequirePremium={() => openPremiumUpsell('offline')}
                style={styles.pill}
              />
              <LyricsButton
                visible={hasLyrics}
                color={ON_TINT}
                onPress={() => goTo(`/track/${track.id}`)}
                style={styles.pill}
              />
              <IconButton
                icon={sleepOn ? 'moon' : 'moon-outline'}
                label={t('player.sleepTimer')}
                color={sleepOn ? colors.accent : ON_TINT}
                size={22}
                style={styles.pill}
                onPress={() => openSheet({ kind: 'sleep' })}
              />
              {shareFits ? (
                <IconButton
                  icon="share-outline"
                  label={t('common.share')}
                  color={ON_TINT}
                  size={22}
                  style={styles.pill}
                  onPress={() =>
                    void shareLink(
                      `/track/${track.id}`,
                      `${track.title} — ${joinArtists(track.artists)}`,
                    )
                  }
                />
              ) : null}
              <IconButton
                icon="shuffle"
                label={shuffle ? t('player.shuffleOn') : t('player.shuffleOff')}
                selected={shuffle}
                color={shuffle ? colors.accent : ON_TINT}
                size={22}
                style={styles.pill}
                onPress={() => {
                  haptics.tap();
                  void toggleShuffle();
                }}
              />
            </View>

            <WaveFromTrackCard
              track={track}
              moving={expanded && status === 'playing'}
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
  top: { flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 },
  headerCenter: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 8 },
  coverArea: { flexGrow: 1, flexBasis: COVER_MIN + 16, justifyContent: 'center' },
  body: { paddingHorizontal: 24, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
  landRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16 },
  bodyLand: { flex: 1, width: undefined, alignSelf: 'auto' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  titleCol: { flex: 1, gap: 2 },
  titleActions: { flexDirection: 'row', marginRight: -10 },
  artistRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  artistBtn: { flexShrink: 1, minHeight: 28, justifyContent: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pills: { flexDirection: 'row', gap: 8, marginTop: 4 },
  pillSlot: { flex: 1, minWidth: HIT },
  pillFill: { width: '100%', flexGrow: 0, flexBasis: 'auto' },
  pill: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    width: undefined,
    minWidth: HIT,
    minHeight: HIT,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  repeatOneWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingTop: 7,
  },
  repeatOne: {
    marginLeft: 24,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatOneText: { fontSize: 9, lineHeight: 11, letterSpacing: 0 },
});
