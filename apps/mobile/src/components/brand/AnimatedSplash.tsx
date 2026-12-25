import { brand } from '@zornavo/brand';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { haptics } from '@/lib/haptics';
import { colors } from '@/theme';
import { SPLASH_IMAGE_DP, splashMark, splashWordmark, type SplashPart } from './splashGeometry';

/**
 * Animatsion splash (ilova sovuq ishga tushganda bir marta).
 *
 * Native splash (expo-splash-screen) faqat belgini ko'rsatadi — `SPLASH_IMAGE_DP` kvadrat, ekran markazida. Bu komponent
 * aynan shu joyda, aynan shu rasm bilan boshlanadi (o'tish sezilmaydi), so'ng:
 *   0–250 ms     belgi joyida, orqasida yumshoq oltin nur paydo bo'ladi;
 *   250–650 ms   belgi yuqoriga suriladi va 0.85 gacha kichrayadi, Play uchburchagidan oltin nur o'tadi;
 *   450–1050 ms  ostida katta ZOʻRNAVO yozuvi: harflar chapdan o'ngga 40 ms oraliq bilan ko'tarilib chiqadi,
 *                oltin ʻ oxirida tepadan tushib, prujinadek joyiga o'rnashadi (tushgan lahzada — bitta yengil tebranish);
 *   1050–1300 ms ushlab turiladi;
 *   1300–1600 ms butun intro so'nadi (1.04 gacha kattalashib), ostidan ilova ko'rinadi.
 * Ilova (shriftlar, sessiya) hali tayyor bo'lmasa — oxirgi kadrda kutadi; ekranga bosish intro'ni o'tkazib yuboradi.
 * "Harakatni kamaytirish" yoqilgan bo'lsa — hech narsa siljimaydi: belgi + yozuv ~600 ms, so'ng so'nish (tebranishsiz).
 * Tebranish o'tkazib yuborilganda ham bo'lmaydi; Sozlamalar → Vibratsiya o'chiq bo'lsa — `lib/haptics` jim.
 */

/** Intro (so'nishgacha) davomiyligi, ms. */
export const INTRO_MS = 1300;
/** So'nish, ms. */
export const FADE_MS = 300;
/** Harakatsiz rejimda belgi + yozuv ko'rinib turadigan vaqt, ms. */
export const REDUCED_HOLD_MS = 600;

const MARK_END_SCALE = 0.85;
const LETTER_START = 450;
const LETTER_STAGGER = 40;
const LETTER_DUR = 380;
const TICK_START = LETTER_START + splashWordmark.letters.length * LETTER_STAGGER + 30;
/** ʻ prujinasining parametrlari (pastdagi `spring` bilan bir xil). */
const SPRING_ZETA = 0.5;
const SPRING_OMEGA = (2 * Math.PI) / 0.3; // ~0.3 s tebranish davri
const SPRING_WD = SPRING_OMEGA * Math.sqrt(1 - SPRING_ZETA * SPRING_ZETA);
/** ʻ birinchi marta joyiga yetgan (tushgan) lahza — prujina 1 ni birinchi kesib o'tishi, intro boshidan ms. */
export const TICK_LAND_MS =
  TICK_START + ((Math.PI - Math.atan2(SPRING_WD, SPRING_ZETA * SPRING_OMEGA)) / SPRING_WD) * 1000;
const SWEEP_START = 300;
const SWEEP_DUR = 340;

// JS jarayoni davomida faqat bir marta (fondan qaytish / issiq deep link — intro yo'q).
let played = false;
/** Intro shu JS jarayonida allaqachon ko'rsatilganmi (sovuq start emas). */
export function splashIntroPlayed(): boolean {
  return played;
}
/** Faqat testlar uchun. */
export function resetSplashIntroForTests(): void {
  played = false;
}

// --- Easing (worklet) --------------------------------------------------------------------------------------------
function clamp01(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function seg(t: number, start: number, dur: number): number {
  'worklet';
  return clamp01((t - start) / dur);
}
function easeOutCubic(p: number): number {
  'worklet';
  return 1 - (1 - p) ** 3;
}
function easeInOutCubic(p: number): number {
  'worklet';
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}
function easeInOutSine(p: number): number {
  'worklet';
  return -(Math.cos(Math.PI * p) - 1) / 2;
}
/** Kam so'ndirilgan prujina (0→1, kichik o'tib ketish bilan), `ms` — boshlanishidan beri o'tgan vaqt. */
function spring(ms: number): number {
  'worklet';
  if (ms <= 0) return 0;
  const zeta = SPRING_ZETA;
  const omega = SPRING_OMEGA;
  const s = ms / 1000;
  const wd = SPRING_WD;
  const env = Math.exp(-zeta * omega * s);
  return 1 - env * (Math.cos(wd * s) + ((zeta * omega) / wd) * Math.sin(wd * s));
}

// --- Layout --------------------------------------------------------------------------------------------------------
export interface SplashLayout {
  /** Belgi kanvasining (SPLASH_IMAGE_DP kvadrat) chap-yuqori burchagi — native splash bilan bir xil. */
  markLeft: number;
  markTop: number;
  /** Intro oxirida belgi qancha yuqoriga suriladi (dp). */
  markShift: number;
  wordLeft: number;
  wordTop: number;
  wordWidth: number;
  wordScale: number;
}

export function splashLayout(width: number, height: number, reduced = false): SplashLayout {
  const C = SPLASH_IMAGE_DP;
  const [mx0, my0, mx1, my1] = splashMark.markBox;
  const markVisible = Math.max(mx1 - mx0, my1 - my0);
  const wordWidth = Math.min(width * 0.62, 340, height * 0.5);
  const wordScale = wordWidth / splashWordmark.width;
  const wordHeight = splashWordmark.height * wordScale;
  const scale = reduced ? 1 : MARK_END_SCALE;
  const markH = markVisible * scale;
  const gap = Math.round(markH * 0.3);
  // Belgi + yozuv guruhi ekran markazidan biroz yuqorida (optik markaz).
  const groupH = markH + gap + wordHeight;
  const groupTop = height / 2 - groupH / 2 - height * 0.05;
  const markShift = reduced ? 0 : Math.max(0, height / 2 - (groupTop + markH / 2));
  const markCenterY = height / 2 - markShift;
  return {
    markLeft: (width - C) / 2,
    markTop: (height - C) / 2,
    markShift,
    wordLeft: (width - wordWidth) / 2,
    wordTop: markCenterY + markH / 2 + gap,
    wordWidth,
    wordScale,
  };
}

// --- Qismlar -------------------------------------------------------------------------------------------------------
function Letter({
  part,
  index,
  clock,
  scale,
  rise,
}: {
  part: SplashPart;
  index: number;
  clock: SharedValue<number>;
  scale: number;
  rise: number;
}) {
  const style = useAnimatedStyle(() => {
    const p = easeOutCubic(seg(clock.value, LETTER_START + index * LETTER_STAGGER, LETTER_DUR));
    return { opacity: clamp01(p * 1.6), transform: [{ translateY: (1 - p) * rise }] };
  });
  return (
    <Animated.Image source={part.source} style={[partStyle(part, scale), style]} fadeDuration={0} />
  );
}

function Tick({ clock, scale, drop }: { clock: SharedValue<number>; scale: number; drop: number }) {
  const part = splashWordmark.tick;
  const style = useAnimatedStyle(() => {
    const ms = clock.value - TICK_START;
    return { opacity: clamp01(ms / 120), transform: [{ translateY: -drop * (1 - spring(ms)) }] };
  });
  return (
    <Animated.Image source={part.source} style={[partStyle(part, scale), style]} fadeDuration={0} />
  );
}

const [PLAY_X0, , PLAY_X1] = splashMark.playBox;
/** Eng keng nur derazasi eni (dp). */
const BAND_W = (PLAY_X1 - PLAY_X0) * 0.9;
/** Ichma-ich derazalar (eng keng derazaga nisbatan): har biri ozgina yorituvchi — markazi yorqin, cheti yumshoq. */
const SWEEP_LAYERS = [1, 0.9, 0.8, 0.7, 0.61, 0.52, 0.43, 0.35, 0.27, 0.2, 0.13, 0.07];

/**
 * Play uchburchagidan o'tadigan nur: vertikal "deraza" (overflow: hidden) ichida Play'ning oq silueti; deraza
 * chapdan o'ngga suriladi, siluet esa teskari suriladi (joyida qoladi). Bir nechta ichma-ich deraza — yumshoq chet.
 */
function SweepBand({
  clock,
  width,
  alpha,
}: {
  clock: SharedValue<number>;
  width: number;
  alpha: number;
}) {
  const outer = useAnimatedStyle(() => {
    const p = easeInOutSine(seg(clock.value, SWEEP_START, SWEEP_DUR));
    const left = PLAY_X0 - BAND_W / 2 + (PLAY_X1 - PLAY_X0 + BAND_W) * p - width / 2;
    return { transform: [{ translateX: left }], opacity: p > 0 && p < 1 ? 1 : 0 };
  });
  const inner = useAnimatedStyle(() => {
    const p = easeInOutSine(seg(clock.value, SWEEP_START, SWEEP_DUR));
    const left = PLAY_X0 - BAND_W / 2 + (PLAY_X1 - PLAY_X0 + BAND_W) * p - width / 2;
    return { transform: [{ translateX: -left }] };
  });
  return (
    <Animated.View style={[styles.band, { width }, outer]}>
      <Animated.Image
        source={splashMark.play}
        style={[styles.canvas, { opacity: alpha }, inner]}
        fadeDuration={0}
      />
    </Animated.View>
  );
}

// --- Komponent -----------------------------------------------------------------------------------------------------
export function AnimatedSplash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const win = useWindowDimensions();
  const [size, setSize] = useState({ width: win.width, height: win.height });
  const reduced = useReducedMotion();
  const clock = useSharedValue(0);
  const fade = useSharedValue(0);
  // Harakatsiz rejimda yozuv faqat shaffoflik bilan chiqadi (siljishsiz).
  const wordIn = useSharedValue(reduced ? 0 : 1);
  // Bosib o'tkazib yuborilgan — ʻ tushish tebranishi bo'lmaydi.
  const skipped = useSharedValue(false);
  const [started, setStarted] = useState(false);
  const startedRef = useRef(false);
  const [introDone, setIntroDone] = useState(false);
  const finished = useRef(false);
  const fadeStarted = useRef(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(
    () => () => {
      if (fallback.current) clearTimeout(fallback.current);
    },
    [],
  );

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    played = true;
    onDoneRef.current();
  }, []);

  // Belgi rasmi chizilgach native splash yashiriladi va intro boshlanadi (rasm yuklanmay qolsa — 500 ms dan keyin).
  const start = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void SplashScreen.hideAsync().catch(() => undefined);
    setStarted(true);
  }, []);
  useEffect(() => {
    const id = setTimeout(start, 500);
    return () => clearTimeout(id);
  }, [start]);

  useEffect(() => {
    if (!started) return;
    if (reduced) wordIn.set(withTiming(1, { duration: 150 }));
    else clock.set(withTiming(INTRO_MS, { duration: INTRO_MS, easing: Easing.linear }));
    const id = setTimeout(() => setIntroDone(true), reduced ? REDUCED_HOLD_MS : INTRO_MS);
    return () => clearTimeout(id);
  }, [started, reduced, clock, wordIn]);

  // Intro tugagan (yoki o'tkazib yuborilgan) va ilova tayyor — so'nish.
  useEffect(() => {
    if (!introDone || !ready || fadeStarted.current) return;
    fadeStarted.current = true;
    fade.set(
      withTiming(1, { duration: FADE_MS, easing: Easing.inOut(Easing.quad) }, (done) => {
        if (done) runOnJS(finish)();
      }),
    );
    // Zaxira: animatsiya callback'i kelmasa ham (masalan, ilova fonga o'tsa) intro yopiladi.
    fallback.current = setTimeout(finish, FADE_MS + 150);
  }, [introDone, ready, fade, finish]);

  // ʻ tushgan lahza (soat TICK_LAND_MS ni kesib o'tganda) — bitta yengil tebranish; faqat to'liq harakatli yo'lda.
  const landTick = useCallback(() => haptics.light(), []);
  useAnimatedReaction(
    () => clock.value,
    (now, prev) => {
      if (reduced || skipped.value || prev === null || prev >= TICK_LAND_MS || now < TICK_LAND_MS)
        return;
      runOnJS(landTick)();
    },
    [reduced, landTick],
  );

  // Bosish — o'tkazib yuborish: ilova tayyor bo'lsa darhol so'nish, aks holda oxirgi kadrda kutish.
  const skip = useCallback(() => {
    start();
    skipped.set(true);
    cancelAnimation(clock);
    clock.set(INTRO_MS);
    wordIn.set(1);
    setIntroDone(true);
  }, [clock, wordIn, start, skipped]);

  const L = splashLayout(size.width, size.height, reduced);
  const wordHeight = splashWordmark.height * L.wordScale;

  const stageStyle = useAnimatedStyle(() => ({
    opacity: 1 - fade.value,
    transform: [{ scale: reduced ? 1 : 1 + 0.04 * fade.value }],
  }));
  const markStyle = useAnimatedStyle(() => {
    const p = easeInOutCubic(seg(clock.value, 250, 400));
    return {
      transform: [{ translateY: -L.markShift * p }, { scale: 1 - (1 - MARK_END_SCALE) * p }],
    };
  });
  const glowStyle = useAnimatedStyle(() => ({
    opacity: reduced ? 0.8 * wordIn.value : 0.8 * easeOutCubic(seg(clock.value, 0, 250)),
  }));
  const wordStyle = useAnimatedStyle(() => ({ opacity: wordIn.value }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0 && (width !== size.width || height !== size.height))
      setSize({ width, height });
  };

  const C = SPLASH_IMAGE_DP;
  const glow = C * 1.55;

  return (
    <View
      testID="animated-splash"
      style={StyleSheet.absoluteFill}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={brand.name}
      onStartShouldSetResponder={() => true}
      onResponderRelease={skip}
    >
      <Animated.View style={[styles.stage, stageStyle]}>
        <Animated.View style={[styles.canvas, { left: L.markLeft, top: L.markTop }, markStyle]}>
          <Animated.Image
            source={splashMark.glow}
            style={[
              {
                position: 'absolute',
                width: glow,
                height: glow,
                left: (C - glow) / 2,
                top: (C - glow) / 2,
              },
              glowStyle,
            ]}
            fadeDuration={0}
          />
          <Image
            testID="animated-splash-mark"
            source={splashMark.source}
            style={styles.canvas}
            onLoad={start}
            fadeDuration={0}
          />
          {reduced ? null : (
            <>
              {SWEEP_LAYERS.map((k) => (
                <SweepBand key={k} clock={clock} width={BAND_W * k} alpha={0.055} />
              ))}
            </>
          )}
        </Animated.View>
        <Animated.View
          testID="animated-splash-wordmark"
          style={[
            {
              position: 'absolute',
              left: L.wordLeft,
              top: L.wordTop,
              width: L.wordWidth,
              height: wordHeight,
            },
            wordStyle,
          ]}
        >
          {splashWordmark.letters.map((part, i) =>
            reduced ? (
              <Image
                key={i}
                source={part.source}
                style={partStyle(part, L.wordScale)}
                fadeDuration={0}
              />
            ) : (
              <Letter
                key={i}
                part={part}
                index={i}
                clock={clock}
                scale={L.wordScale}
                rise={wordHeight * 0.35}
              />
            ),
          )}
          {reduced ? (
            <Image
              source={splashWordmark.tick.source}
              style={partStyle(splashWordmark.tick, L.wordScale)}
              fadeDuration={0}
            />
          ) : (
            <Tick clock={clock} scale={L.wordScale} drop={wordHeight * 0.45} />
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function partStyle(part: SplashPart, scale: number) {
  return {
    position: 'absolute' as const,
    left: part.x * scale,
    top: part.y * scale,
    width: part.w * scale,
    height: part.h * scale,
  };
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: colors.bg },
  canvas: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: SPLASH_IMAGE_DP,
    height: SPLASH_IMAGE_DP,
  },
  band: { position: 'absolute', left: 0, top: 0, height: SPLASH_IMAGE_DP, overflow: 'hidden' },
});
