import { blendSkyPalette, hexToRgb, rgbToHex, type OqimSkyKey, type Rgb } from '@zornavo/brand';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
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

// Oq (alfa kanalli) rasmlar palitra rangiga bo'yaladi — har bir mashg'ulot uchun alohida rasm kerak emas.
const GLOW = require('../../assets/oqim/glow.png') as ImageSourcePropType;
const WAVE_A = require('../../assets/oqim/wave-a.png') as ImageSourcePropType;
const WAVE_B = require('../../assets/oqim/wave-b.png') as ImageSourcePropType;

/** Nurning tashqi halqasi: to'lqin rangining to'qroq, qizg'ishroq turi (web shaderi bilan bir xil koeffitsient). */
const edgeOf = (c: Rgb): Rgb => [Math.min(1, c[0] * 1.25), c[1] * 0.5, c[2] * 0.8];

interface Strand {
  src: ImageSourcePropType;
  color: 0 | 1;
  opacity: number;
  /** Bitta davrni bosib o'tish vaqti (ms) va yo'nalish. */
  ms: number;
  dir: 1 | -1;
  height: number;
}
const STRANDS: Strand[] = [
  { src: WAVE_A, color: 0, opacity: 0.85, ms: 13000, dir: 1, height: 150 },
  { src: WAVE_B, color: 1, opacity: 0.7, ms: 17000, dir: -1, height: 130 },
  { src: WAVE_A, color: 1, opacity: 0.45, ms: 23000, dir: -1, height: 100 },
];

/** Uzluksiz suriladigan to'lqin chizig'i: davri `period` bo'lgan rasm yonma-yon takrorlanadi. */
function WaveStrand({
  s,
  color,
  width,
  centerY,
  scale,
  playing,
  reduce,
}: {
  s: Strand;
  color: string;
  width: number;
  centerY: number;
  scale: number;
  playing: boolean;
  reduce: boolean;
}) {
  const period = Math.min(700, Math.max(360, width));
  const tiles = Math.ceil(width / period) + 1;
  const x = useSharedValue(0);
  const amp = useSharedValue(playing ? 1 : 0.45);
  useEffect(() => {
    if (reduce) {
      x.value = 0.3;
      return;
    }
    x.value = 0;
    x.value = withRepeat(
      withTiming(1, { duration: playing ? s.ms * 0.5 : s.ms, easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(x);
  }, [playing, reduce, s.ms, x]);
  useEffect(() => {
    if (!playing || reduce) {
      amp.value = withTiming(playing ? 1 : 0.45, { duration: reduce ? 0 : 700 });
      return;
    }
    amp.value = withRepeat(
      withSequence(
        withTiming(1.15, { duration: 900, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.75, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
    return () => cancelAnimation(amp);
  }, [playing, reduce, amp]);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: s.dir === 1 ? -x.value * period : (x.value - 1) * period },
      { scaleY: amp.value },
    ],
  }));
  const h = s.height * scale;
  return (
    <Animated.View
      style={[
        styles.strand,
        { top: centerY - h / 2, height: h, width: period * tiles, opacity: s.opacity },
        style,
      ]}
    >
      {Array.from({ length: tiles }, (_, i) => (
        <Image
          key={i}
          source={s.src}
          resizeMode="stretch"
          tintColor={color}
          style={{ width: period, height: h }}
        />
      ))}
    </Animated.View>
  );
}

function Glow({
  color,
  size,
  centerY,
  opacity,
}: Record<'size' | 'centerY' | 'opacity', number> & { color: string }) {
  return (
    <Image
      source={GLOW}
      resizeMode="stretch"
      tintColor={color}
      style={[
        styles.glow,
        { width: size, height: size, marginLeft: -size / 2, top: centerY - size / 2, opacity },
      ]}
    />
  );
}

/**
 * "Mening to'lqinim" foni (web shaderining yengil ekvivalenti): markazdagi tugma ortida palitra rangidagi yumshoq nur
 * va undan yon tomonlarga oqib turgan to'lqin chiziqlari. Ijroda to'lqin balandlashadi va tezlashadi, pauzada fon
 * xiralashadi. Chekkalar sahifa foniga singadi. "Harakatni kamaytirish" — statik.
 */
export function OqimSky({
  skyKey,
  cover,
  playing,
  paused,
  centerY,
}: {
  skyKey: OqimSkyKey;
  cover?: string | null;
  playing: boolean;
  paused: boolean;
  /** Nur markazi (px, tepadan). Berilmasa — balandlikning yarmi, kichik ko'rinish (sozlash paneli). */
  centerY?: number;
}) {
  const reduce = useReducedMotion();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const pal = blendSkyPalette(skyKey, cover && (playing || paused) ? [hexToRgb(cover)] : null);
  const [glow, wave, accent] = pal.map(rgbToHex) as [string, string, string];
  const edge = rgbToHex(edgeOf(pal[1]));
  const preview = centerY === undefined;
  const cy = centerY ?? box.height / 2;
  const size = preview ? box.width : Math.min(760, Math.max(box.width, 360));

  const dim = useSharedValue(paused ? 1 : 0);
  useEffect(() => {
    dim.value = withTiming(paused ? 1 : 0, { duration: reduce ? 0 : 800 });
  }, [paused, reduce, dim]);
  const dimStyle = useAnimatedStyle(() => ({ opacity: dim.value * 0.4 }));

  const beat = useSharedValue(0);
  useEffect(() => {
    if (reduce) {
      beat.value = 0;
      return;
    }
    beat.value = withRepeat(
      withTiming(1, { duration: playing ? 950 : 3600, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(beat);
  }, [playing, reduce, beat]);
  const beatStyle = useAnimatedStyle(() => ({ opacity: 0.78 + beat.value * 0.22 }));

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.root]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID="oqim-sky"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBox((b) => (b.width === width && b.height === height ? b : { width, height }));
      }}
    >
      {box.width > 0 && cy > 0 ? (
        <Animated.View
          key={`${skyKey}:${glow}${wave}${accent}`}
          entering={reduce ? undefined : FadeIn.duration(800)}
          exiting={reduce ? undefined : FadeOut.duration(800)}
          style={StyleSheet.absoluteFill}
        >
          <Glow color={edge} size={size * 2.3} centerY={cy} opacity={0.75} />
          <Glow color={wave} size={size * 1.75} centerY={cy} opacity={0.95} />
          <Animated.View style={[StyleSheet.absoluteFill, beatStyle]}>
            <Glow color={glow} size={size * 1.2} centerY={cy} opacity={0.8} />
          </Animated.View>
          {STRANDS.map((s, i) => (
            <WaveStrand
              key={i}
              s={s}
              color={s.color ? glow : accent}
              width={box.width}
              centerY={cy}
              scale={preview ? 0.5 : 1}
              playing={playing}
              reduce={reduce}
            />
          ))}
        </Animated.View>
      ) : null}
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, dimStyle]} />
      {/* Tepada holat paneli, pastda sahifa foni bilan qo'shilib ketadi; matn ostida soya (AA kontrast). */}
      {preview ? null : (
        <LinearGradient
          colors={[
            'rgba(9,9,11,0.72)',
            'rgba(9,9,11,0)',
            'rgba(9,9,11,0)',
            'rgba(9,9,11,0.82)',
            colors.bg,
          ]}
          locations={[0, 0.26, 0.5, 0.74, 0.97]}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden' },
  glow: { position: 'absolute', left: '50%' },
  strand: { position: 'absolute', left: 0, flexDirection: 'row' },
  dim: { backgroundColor: '#000' },
});
