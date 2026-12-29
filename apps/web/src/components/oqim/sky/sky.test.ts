import {
  blendSkyPalette,
  dominantColors,
  hexToRgb,
  oqimSky,
  rgbToHex,
  skyKeyOf,
  OQIM_SKY_KEYS,
} from '@zornavo/brand';
import { OQIM_ACTIVITIES } from '@zornavo/shared';
import { describe, expect, it } from 'vitest';
import { isSoftwareRenderer } from './sky-renderer';
import { SKY_BINS, approach, bassOf, foldBytes, levelOf, syntheticSpectrum } from './spectrum';

describe('oqim osmoni palitralari', () => {
  it('har bir mashg‘ulot uchun palitra bor, nomaʼlum — default', () => {
    for (const a of OQIM_ACTIVITIES) expect(OQIM_SKY_KEYS).toContain(a);
    expect(skyKeyOf('workout')).toBe('workout');
    expect(skyKeyOf(null)).toBe('default');
    expect(skyKeyOf('nope')).toBe('default');
  });
  it('hex ↔ rgb', () => {
    expect(rgbToHex(hexToRgb('#facc15'))).toBe('#facc15');
    expect(hexToRgb('#fff')).toEqual([1, 1, 1]);
  });
  it('muqova ranglari aralashtiriladi, glow doim oltinga tortiladi', () => {
    const plain = blendSkyPalette('sleep');
    const withCover = blendSkyPalette('sleep', [[1, 0, 0]]);
    expect(withCover[1][0]).toBeGreaterThan(plain[1][0]);
    const glow = hexToRgb(oqimSky.sleep.glow);
    expect(plain[0][0]).toBeGreaterThan(glow[0]); // oltin (#facc15) qizil kanali yuqori
  });
});

describe('dominantColors', () => {
  const px = (rgba: number[][], n: number) =>
    new Uint8ClampedArray(rgba.flatMap((c) => Array.from({ length: n }, () => c)).flat());
  it('ko‘p uchraydigan to‘yingan rang birinchi, qorong‘i/shaffof/oq piksellar tashlanadi', () => {
    const data = px([[220, 30, 40, 255]], 60);
    const extra = px(
      [
        [0, 0, 0, 255],
        [255, 255, 255, 255],
        [40, 200, 90, 0],
        [30, 90, 220, 255],
      ],
      20,
    );
    const all = new Uint8ClampedArray([...data, ...extra]);
    const c = dominantColors(all);
    expect(c.length).toBe(2);
    expect(rgbToHex(c[0]!)).toBe('#dc1e28');
    expect(c[1]![2]).toBeGreaterThan(0.8);
  });
  it('rang topilmasa — bo‘sh', () => {
    expect(dominantColors(px([[0, 0, 0, 255]], 10))).toEqual([]);
  });
});

describe('spektr', () => {
  it('sintetik spektr 0..1 oralig‘ida va deterministik', () => {
    const a = syntheticSpectrum(1.2, new Float32Array(SKY_BINS));
    const b = syntheticSpectrum(1.2, new Float32Array(SKY_BINS));
    expect([...a]).toEqual([...b]);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0.02);
    expect(Math.max(...a)).toBeLessThanOrEqual(1);
    expect(bassOf(a)).toBeGreaterThan(levelOf(a) * 0.8);
  });
  it('analyser baytlari 64 polosaga yig‘iladi; jimlik — false', () => {
    const out = new Float32Array(SKY_BINS);
    expect(foldBytes(new Uint8Array(64), out)).toBe(false);
    const bytes = new Uint8Array(64).fill(255);
    expect(foldBytes(bytes, out)).toBe(true);
    expect(out[10]).toBe(1);
  });
  it('approach ~800 ms ichida maqsadga yaqinlashadi', () => {
    expect(approach(0, 1, 0.8)).toBeGreaterThan(0.93);
    expect(approach(0, 1, 0)).toBe(0);
  });
});

it('dasturiy (GPU’siz) chizish aniqlanadi, haqiqiy videokarta — yo‘q', () => {
  for (const n of [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)',
    'llvmpipe (LLVM 15)',
    'Microsoft Basic Render Driver',
  ])
    expect(isSoftwareRenderer(n)).toBe(true);
  for (const n of [
    'Apple GPU',
    'Adreno (TM) 610',
    'Mali-G57',
    'ANGLE (Intel, Intel(R) UHD Graphics)',
  ])
    expect(isSoftwareRenderer(n)).toBe(false);
});
