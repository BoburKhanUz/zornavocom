/**
 * AVTOMATIK YARATILGAN: `python3 packages/brand/scripts/build-logo-assets.py export`. Qo'lda tahrirlamang.
 * Animatsion splash (AnimatedSplash.tsx) aktivlarining geometriyasi — assets/brand/splash/* bilan birga yaratiladi.
 */
import type { ImageSourcePropType } from 'react-native';

export interface SplashPart {
  x: number;
  y: number;
  w: number;
  h: number;
  source: ImageSourcePropType;
}

/** Native splash rasmi tomoni (dp) — app.config.ts dagi expo-splash-screen `imageWidth` bilan bir xil. */
export const SPLASH_IMAGE_DP = 200;

/** Belgi kanvasi (SPLASH_IMAGE_DP kvadrat, dp): belgi va Play uchburchagining chegaralari [x0, y0, x1, y1]. */
export const splashMark = {
  source: require('../../../assets/brand/splash/mark.png') as ImageSourcePropType,
  play: require('../../../assets/brand/splash/play.png') as ImageSourcePropType,
  glow: require('../../../assets/brand/splash/glow.png') as ImageSourcePropType,
  markBox: [38, 38, 162, 162] as const,
  playBox: [124, 71, 162, 138] as const,
};

/** Katta yozuv: kanvas 340×53 (1x px); harflar (chapdan o'ngga) va oltin ʻ — kanvasdagi to'rtburchaklari. */
export const splashWordmark: {
  width: number;
  height: number;
  letters: SplashPart[];
  tick: SplashPart;
} = {
  width: 340,
  height: 53,
  letters: [
    { x: 0, y: 0, w: 50, h: 53, source: require('../../../assets/brand/splash/letter-1.png') },
    { x: 50, y: 0, w: 48, h: 53, source: require('../../../assets/brand/splash/letter-2.png') },
    { x: 108, y: 0, w: 48, h: 53, source: require('../../../assets/brand/splash/letter-3.png') },
    { x: 156, y: 0, w: 49, h: 53, source: require('../../../assets/brand/splash/letter-4.png') },
    { x: 202, y: 0, w: 52, h: 53, source: require('../../../assets/brand/splash/letter-5.png') },
    { x: 242, y: 0, w: 53, h: 53, source: require('../../../assets/brand/splash/letter-6.png') },
    { x: 293, y: 0, w: 47, h: 53, source: require('../../../assets/brand/splash/letter-7.png') },
  ],
  tick: { x: 99, y: 0, w: 13, h: 26, source: require('../../../assets/brand/splash/tick.png') },
};
