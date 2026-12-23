import { loudnessGainDb } from './loudness';

describe('loudnessGainDb', () => {
  it('maqsadga yetkazadi, true peak −1 dBTP dan oshmaydi', () => {
    expect(loudnessGainDb(-20, -10, -14)).toBe(6);
    expect(loudnessGainDb(-20, -3, -14)).toBe(2);
  });
  it('baland trekni pasaytiradi (cheklanmaydi)', () => {
    expect(loudnessGainDb(-8, 0.5, -14)).toBe(-6);
  });
  it('o\'lchanmagan — null, jimjitlik — 0, haddan tashqari — ±24', () => {
    expect(loudnessGainDb(null, null, -14)).toBeNull();
    expect(loudnessGainDb(-80, -60, -14)).toBe(0);
    expect(loudnessGainDb(-60, null, -14)).toBe(24);
  });
});
