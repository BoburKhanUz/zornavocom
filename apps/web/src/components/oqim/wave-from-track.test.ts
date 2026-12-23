import { describe, expect, it } from 'vitest';
import { artistInitials } from '@/components/player/artist-avatar';
import { waveCardState } from './wave-from-track';

describe('pleyer: "Shu trekdan to\'lqin" va artist rasmi', () => {
  it('karta holatlari', () => {
    const base = { flagOn: true, locked: false, starting: false, activeForTrack: false };
    expect(waveCardState(base)).toBe('idle');
    expect(waveCardState({ ...base, starting: true })).toBe('starting');
    expect(waveCardState({ ...base, locked: true })).toBe('locked');
    expect(waveCardState({ ...base, locked: true, activeForTrack: true })).toBe('active');
    expect(waveCardState({ ...base, flagOn: false })).toBe('hidden');
  });

  it('bosh harflar', () => {
    expect(artistInitials('Yulduz Usmonova')).toBe('YU');
    expect(artistInitials(' konsta ')).toBe('K');
    expect(artistInitials('')).toBe('');
  });
});
