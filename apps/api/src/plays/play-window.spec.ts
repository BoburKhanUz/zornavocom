import { assertPlayTimestamp, isPlayTimestampAccepted } from './play-window';

describe('play qabul oynasi', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  it('[now − 14 kun, now + 5 daqiqa]', () => {
    expect(isPlayTimestampAccepted(new Date('2026-12-08T12:00:00Z'), now)).toBe(true);
    expect(isPlayTimestampAccepted(new Date('2026-12-08T11:59:59Z'), now)).toBe(false);
    expect(isPlayTimestampAccepted(new Date('2026-12-22T12:05:00Z'), now)).toBe(true);
    expect(isPlayTimestampAccepted(new Date('2026-12-22T12:05:01Z'), now)).toBe(false);
    expect(isPlayTimestampAccepted(new Date('invalid'), now)).toBe(false);
  });
  it('oynadan tashqari — 400', () => {
    expect(() => assertPlayTimestamp(new Date('2020-01-01T00:00:00Z'), now)).toThrow(
      expect.objectContaining({ code: 'PLAY_TIMESTAMP_OUT_OF_RANGE' }),
    );
  });
});
