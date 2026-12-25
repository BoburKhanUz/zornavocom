import { analyzePcm, estimateTempo, FEATURE_SAMPLE_RATE } from './audio-features';

const SR = FEATURE_SAMPLE_RATE;
/** Sintetik signal: `bpm` tezlikdagi qisqa "klik"lar (1 kHz, 30 ms). */
function clicks(bpm: number, seconds: number, amp = 0.8): Float32Array {
  const out = new Float32Array(SR * seconds);
  const period = Math.round((60 / bpm) * SR);
  for (let i = 0; i < out.length; i++)
    if (i % period < 0.03 * SR) out[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / SR);
  return out;
}
function tone(seconds: number, amp: number): Float32Array {
  return Float32Array.from(
    { length: SR * seconds },
    (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / SR),
  );
}

describe('audio xususiyatlari (DSP)', () => {
  it.each([90, 120, 150])('tempo: %i BPM klik treki (±3% yoki 2× xato)', (bpm) => {
    const f = analyzePcm(clicks(bpm, 30));
    expect(f.tempoBpm).not.toBeNull();
    const ratio = f.tempoBpm! / bpm;
    expect([0.5, 1, 2].some((r) => Math.abs(ratio - r) / r < 0.03)).toBe(true);
    expect(f.tempoConfidence).toBeGreaterThan(0.3);
  });

  it("doimiy sokin ton: tempo yo'q, energiya past, dinamika ~0", () => {
    const f = analyzePcm(tone(20, 0.02));
    expect(f.tempoBpm).toBeNull();
    expect(f.energy).toBeLessThan(0.15);
    expect(f.dynamicRangeDb).toBeLessThan(1);
  });

  it('baland ritmik signal sokin tondan energiyaliroq', () => {
    expect(analyzePcm(clicks(128, 20, 0.95)).energy).toBeGreaterThan(
      analyzePcm(tone(20, 0.05)).energy,
    );
  });

  it('juda qisqa audio — xavfsiz standart qiymatlar', () => {
    expect(analyzePcm(new Float32Array(100))).toMatchObject({ tempoBpm: null, energy: 0 });
    expect(estimateTempo(new Float64Array(10), 43)).toEqual({ bpm: null, confidence: 0 });
  });
});
