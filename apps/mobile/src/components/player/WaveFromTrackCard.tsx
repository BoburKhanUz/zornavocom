import { waveStrandColors } from '@zornavo/brand';
import type { TrackSummary } from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { ActivityIndicator, Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { withAlpha } from '@/lib/coverColor';
import { useCoverPalette } from '@/lib/coverPalette';
import { useOqim } from '@/oqim/core';
import { useOqimT } from '@/oqim/i18n';
import { startWaveWithToast, useCurrentWave, useWaveAccess } from '@/oqim/waveRuntime';
import { colors, radius } from '@/theme';
import { waveCardState } from './extrasState';

const WAVE_A = require('../../../assets/oqim/wave-a.png') as ImageSourcePropType;
const WAVE_B = require('../../../assets/oqim/wave-b.png') as ImageSourcePropType;
/** To'lqin rasmining takrorlanish kengligi. */
const PERIOD = 420;

/**
 * Pleyer pastidagi "Shu trekdan to'lqin" tasmasi — yagona "To'lqin" funksiyasining kirish nuqtasi (`startWave`). Joriy
 * trek to'xtamaydi — undan keyingi navbat to'lqin bilan almashtiriladi. Oqim huquqi bo'lmasa — bepul dvigatel (radio);
 * Premium taklifi boshlanganda xabar (toast) bilan beriladi, pleyerda joy egallamaydi.
 */
export function WaveFromTrackCard({
  track,
  moving,
  onRequireLogin,
  onRequirePremium,
}: {
  track: TrackSummary;
  /** Pleyer ochiq va ijro ketyapti: to'lqin chiziqlari suriladi (yopiq bo'lsa batareya sarflanmaydi). */
  moving: boolean;
  onRequireLogin: () => void;
  onRequirePremium: () => void;
}) {
  const t = useOqimT();
  const access = useWaveAccess();
  const starting = useOqim((s) => s.starting);
  const wave = useCurrentWave();
  const { color: tint, palette } = useCoverPalette(track.coverUrl);
  const strands = waveStrandColors(palette);
  const state = waveCardState({
    flagOn: access.enabled,
    starting,
    activeForTrack: wave?.seed.type === 'track' && wave.seed.id === track.id,
  });
  if (state === 'hidden') return null;

  const start = () => {
    if (state !== 'idle' || access.loading) return;
    void startWaveWithToast({ type: 'track', track }, access, {
      login: onRequireLogin,
      premium: onRequirePremium,
    });
  };

  const active = state === 'active';
  return (
    <PressableScale
      onPress={start}
      disabled={active}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={
        active ? t('fromTrackActive') : `${t('fromTrack')}: ${track.title}. ${t('fromTrackHint')}`
      }
      accessibilityState={{ busy: state === 'starting', disabled: active }}
      style={styles.card}
      testID="player-wave-card"
    >
      <LinearGradient
        colors={[withAlpha(tint, 0.5), withAlpha(strands[1], 0.14), withAlpha(strands[2], 0.22)]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <WaveLines moving={active && moving} strands={strands} />
      {/* Yozuv ortida chiziqlar xiralashadi — matn aniq o'qiladi */}
      <LinearGradient
        colors={['rgba(9,9,11,0)', 'rgba(9,9,11,0.45)', 'rgba(9,9,11,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <Text variant="caption" color={colors.accent} numberOfLines={1} style={styles.label}>
        {active ? t('fromTrackActive') : t('fromTrack')}
      </Text>
      <View style={styles.titleRow}>
        {state === 'starting' ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Icon name={active ? 'pulse' : 'play'} size={16} color={colors.text} />
        )}
        <Text variant="subheading" numberOfLines={1} style={styles.title}>
          {track.title}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Tasmadagi uch chiziq: oltin (brend) va muqovaning ikki rangi. Faqat to'lqin ijrosida suriladi. */
function WaveLines({ moving, strands }: { moving: boolean; strands: string[] }) {
  const reduce = useReducedMotion();
  const x = useSharedValue(0);
  const run = moving && !reduce;
  useEffect(() => {
    if (!run) return;
    x.value = 0;
    x.value = withRepeat(withTiming(1, { duration: 9000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(x);
  }, [run, x]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: -x.value * PERIOD }] }));
  const b = useAnimatedStyle(() => ({ transform: [{ translateX: (x.value - 1) * PERIOD }] }));
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {[
        { src: WAVE_A, style: a, opacity: 0.75, shift: 0 },
        { src: WAVE_B, style: b, opacity: 0.8, shift: 0 },
        { src: WAVE_A, style: b, opacity: 0.7, shift: -PERIOD / 3 },
      ].map((l, i) => (
        <Animated.View
          key={i}
          style={[styles.lines, { opacity: l.opacity, left: l.shift }, l.style]}
        >
          {[0, 1, 2, 3].map((n) => (
            <Image
              key={n}
              source={l.src}
              resizeMode="stretch"
              tintColor={strands[i]}
              style={styles.line}
            />
          ))}
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 4,
    minHeight: 64,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(250,204,21,0.35)',
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: { fontWeight: '600' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  title: { flexShrink: 1 },
  lines: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: PERIOD * 4,
    flexDirection: 'row',
  },
  line: { width: PERIOD, height: '100%' },
});
