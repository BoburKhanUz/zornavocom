import { blendSkyPalette, hexToRgb, oqimSky, rgbToHex, type OqimSkyKey } from '@zornavo/brand';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { colors } from '@/theme';

const alpha = (hex: string, a: number) =>
  `${hex}${Math.round(a * 255)
    .toString(16)
    .padStart(2, '0')}`;

interface Band {
  /** Gradient yo'nalishi (0..1 koordinatalar). */
  start: { x: number; y: number };
  end: { x: number; y: number };
  color: 0 | 1 | 2;
  opacity: number;
  /** Sekin tebranish: siljish (px), burilish (grad), davomiylik (ms). */
  dx: number;
  dy: number;
  rot: number;
  ms: number;
}

const BANDS: Band[] = [
  {
    start: { x: 0, y: 0.2 },
    end: { x: 1, y: 0.8 },
    color: 1,
    opacity: 0.85,
    dx: 60,
    dy: 30,
    rot: 10,
    ms: 11000,
  },
  {
    start: { x: 1, y: 0 },
    end: { x: 0, y: 1 },
    color: 0,
    opacity: 0.7,
    dx: -70,
    dy: 40,
    rot: -14,
    ms: 14000,
  },
  {
    start: { x: 0.2, y: 0 },
    end: { x: 0.8, y: 1 },
    color: 2,
    opacity: 0.4,
    dx: 40,
    dy: -50,
    rot: 18,
    ms: 9000,
  },
  {
    start: { x: 0, y: 0.75 },
    end: { x: 1, y: 0.35 },
    color: 1,
    opacity: 0.55,
    dx: -50,
    dy: -30,
    rot: 12,
    ms: 12500,
  },
];

function SilkBand({
  band,
  colorHex,
  playing,
  reduce,
}: {
  band: Band;
  colorHex: string;
  playing: boolean;
  reduce: boolean;
}) {
  const p = useSharedValue(0.5);
  useEffect(() => {
    if (reduce) {
      p.value = 0.5;
      return;
    }
    const ms = playing ? band.ms * 0.55 : band.ms;
    p.value = withRepeat(
      withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(p);
  }, [band.ms, playing, reduce, p]);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: (p.value - 0.5) * 2 * band.dx },
      { translateY: (p.value - 0.5) * 2 * band.dy },
      { rotate: `${(p.value - 0.5) * 2 * band.rot}deg` },
    ],
  }));
  return (
    <Animated.View style={[styles.band, style]}>
      <LinearGradient
        colors={[alpha(colorHex, 0), alpha(colorHex, band.opacity), alpha(colorHex, 0)]}
        locations={[0.32, 0.5, 0.68]}
        start={band.start}
        end={band.end}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/** Zarb bilan "nafas oladigan" yumshoq nur (boxShadow — iOS/Android yangi arxitekturada va web'da). */
function Glow({
  colorHex,
  playing,
  reduce,
}: {
  colorHex: string;
  playing: boolean;
  reduce: boolean;
}) {
  const s = useSharedValue(0);
  useEffect(() => {
    if (reduce) {
      s.value = 0;
      return;
    }
    s.value = playing
      ? withRepeat(
          withSequence(
            withTiming(1, { duration: 120, easing: Easing.out(Easing.quad) }),
            withTiming(0, { duration: 356, easing: Easing.in(Easing.quad) }),
          ),
          -1,
          false,
        )
      : withRepeat(withTiming(1, { duration: 3600, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(s);
  }, [playing, reduce, s]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + s.value * (playing ? 0.12 : 0.08) }],
    opacity: 0.55 + s.value * 0.25,
  }));
  return (
    <Animated.View
      style={[
        styles.glow,
        {
          backgroundColor: alpha(colorHex, 0.5),
          boxShadow: `0 0 120px 90px ${alpha(colorHex, 0.45)}`,
        },
        style,
      ]}
    />
  );
}

/**
 * "Kayfiyat osmoni" (mobil): web WebGL osmonining yengil ekvivalenti — mashg'ulot palitrasidagi gradient
 * qatlamlari sekin suzadi, ijroda tezlashadi va zarb bilan nur "nafas oladi"; pauzada xiralashadi.
 * Palitra almashganda qatlamlar ~800 ms ichida almashadi (cross-fade). "Harakatni kamaytirish" — statik.
 */
export function OqimSky({
  skyKey,
  cover,
  playing,
  paused,
}: {
  skyKey: OqimSkyKey;
  cover?: string | null;
  playing: boolean;
  paused: boolean;
}) {
  const reduce = useReducedMotion();
  const pal = blendSkyPalette(skyKey, cover && (playing || paused) ? [hexToRgb(cover)] : null).map(
    rgbToHex,
  );
  const base = oqimSky[skyKey].base;
  const dim = useSharedValue(paused ? 1 : 0);
  useEffect(() => {
    dim.value = withTiming(paused ? 1 : 0, { duration: reduce ? 0 : 800 });
  }, [paused, reduce, dim]);
  const dimStyle = useAnimatedStyle(() => ({ opacity: dim.value * 0.45 }));
  const key = `${skyKey}:${pal.join('')}`;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID="oqim-sky"
    >
      <Animated.View
        key={key}
        entering={reduce ? undefined : FadeIn.duration(800)}
        exiting={reduce ? undefined : FadeOut.duration(800)}
        style={StyleSheet.absoluteFill}
      >
        <LinearGradient
          colors={[base, alpha(pal[1]!, 0.35), base]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
        />
        <Glow colorHex={pal[0]!} playing={playing} reduce={reduce} />
        {BANDS.map((b, i) => (
          <SilkBand key={i} band={b} colorHex={pal[b.color]!} playing={playing} reduce={reduce} />
        ))}
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, dimStyle]} />
      {/* O'qilish uchun: markazda yumshoq parda va pastda sahifa foniga o'tish */}
      <LinearGradient
        colors={[colors.bg, 'rgba(9,9,11,0)', 'rgba(9,9,11,0.35)', 'rgba(9,9,11,0)', colors.bg]}
        locations={[0, 0.12, 0.42, 0.7, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  band: { position: 'absolute', left: '-50%', top: '-25%', width: '200%', height: '150%' },
  glow: {
    position: 'absolute',
    left: '50%',
    top: '34%',
    width: 160,
    height: 160,
    marginLeft: -80,
    marginTop: -80,
    borderRadius: 80,
  },
  dim: { backgroundColor: '#000' },
});
