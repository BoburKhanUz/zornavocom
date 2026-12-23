import { describe, expect, it } from 'vitest';
import {
  EQ_PRESETS,
  EQ_BANDS,
  clampCrossfade,
  crossfadeGains,
  dbToGain,
  elementVolume,
  isEqPreset,
  normalizationGain,
} from './dsp';

describe('audio DSP', () => {
  it('dB → chiziqli', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(dbToGain(6)).toBeCloseTo(1.995, 3);
  });

  it("normallashtirish: o'chiq/o'lchanmagan → 1; WebAudio yo'q — faqat pasaytirish", () => {
    expect(normalizationGain(-6, false, true)).toBe(1);
    expect(normalizationGain(null, true, true)).toBe(1);
    expect(normalizationGain(undefined, true, true)).toBe(1);
    expect(normalizationGain(-6, true, false)).toBeCloseTo(0.501, 3);
    expect(normalizationGain(4, true, false)).toBe(1);
    expect(normalizationGain(4, true, true)).toBeCloseTo(1.585, 3);
    // +12 dB dan oshmaydi
    expect(normalizationGain(30, true, true)).toBeCloseTo(dbToGain(12), 5);
  });

  it('crossfade — teng quvvatli egri', () => {
    expect(crossfadeGains(0)).toEqual([1, 0]);
    const [a, b] = crossfadeGains(1);
    expect(a).toBeCloseTo(0, 6);
    expect(b).toBe(1);
    const [m1, m2] = crossfadeGains(0.5);
    expect(m1 ** 2 + m2 ** 2).toBeCloseTo(1, 6);
    expect(crossfadeGains(2)).toEqual(crossfadeGains(1));
  });

  it('element balandligi', () => {
    expect(elementVolume(0.8, 1, 0.5, false)).toBeCloseTo(0.4);
    expect(elementVolume(0.8, 1, 2, true)).toBeCloseTo(0.8);
    expect(elementVolume(0.8, 0.5, 1, true)).toBeCloseTo(0.4);
    expect(elementVolume(2, 1, 1, false)).toBe(1);
  });

  it('ekvalayzer presetlari va crossfade chegarasi', () => {
    for (const g of Object.values(EQ_PRESETS)) expect(g).toHaveLength(EQ_BANDS.length);
    expect(isEqPreset('bass')).toBe(true);
    expect(isEqPreset('toString')).toBe(false);
    expect(clampCrossfade(-3)).toBe(0);
    expect(clampCrossfade(5.4)).toBe(5);
    expect(clampCrossfade(99)).toBe(12);
    expect(clampCrossfade(Number.NaN)).toBe(0);
  });
});

describe('EQ presetlari mobil bilan bir xil (packages/shared)', () => {
  it('EQ_PRESETS === EQ_PRESET_GAINS, EQ_BANDS === EQ_BANDS_HZ', async () => {
    const shared = await import('@zornavo/shared');
    const dsp = await import('./dsp');
    expect(dsp.EQ_PRESETS).toEqual(shared.EQ_PRESET_GAINS);
    expect([...dsp.EQ_BANDS]).toEqual([...shared.EQ_BANDS_HZ]);
    expect(dsp.CROSSFADE_MAX_SEC).toBe(shared.CROSSFADE_LIMIT_SEC);
  });
});
