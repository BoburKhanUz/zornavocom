import { describe, expect, it } from 'vitest';
import {
  canSubmit,
  clampRingtoneRange,
  defaultRingtoneRange,
  formatMs,
  isEditableStatus,
  parseTime,
  parseYoutubeId,
} from './media-extras';

describe('kliplar va ringtonlar yordamchilari', () => {
  it('tahrirlash/yuborish holatlari API qoidasiga mos', () => {
    expect(isEditableStatus('draft')).toBe(true);
    expect(isEditableStatus('rejected')).toBe(true);
    expect(isEditableStatus('in_review')).toBe(false);
    expect(canSubmit({ status: 'draft', processing: 'pending' }, 'video')).toBe(true);
    expect(canSubmit({ status: 'draft', processing: 'failed' }, 'video')).toBe(false);
    expect(canSubmit({ status: 'published', processing: 'ready' }, 'video')).toBe(false);
    expect(canSubmit({ status: 'draft', processing: 'processing' }, 'ringtone')).toBe(false);
    expect(canSubmit({ status: 'rejected', processing: 'ready' }, 'ringtone')).toBe(true);
  });

  it('vaqt formati va kiritish', () => {
    expect(formatMs(0)).toBe('0:00');
    expect(formatMs(75_900)).toBe('1:15');
    expect(formatMs(-5)).toBe('0:00');
    expect(parseTime('1:15')).toBe(75_000);
    expect(parseTime('42')).toBe(42_000);
    expect(parseTime('1:75')).toBeNull();
    expect(parseTime('abc')).toBeNull();
  });

  it('rington kesmasi 5–30 s va trek ichida', () => {
    expect(clampRingtoneRange(10_000, 60_000, 200_000)).toEqual({
      startMs: 10_000,
      durationMs: 30_000,
    });
    expect(clampRingtoneRange(0, 1_000, 200_000)).toEqual({ startMs: 0, durationMs: 5_000 });
    expect(clampRingtoneRange(190_000, 30_000, 200_000)).toEqual({
      startMs: 170_000,
      durationMs: 30_000,
    });
    expect(clampRingtoneRange(-50, 20_000, 200_000)).toEqual({ startMs: 0, durationMs: 20_000 });
    expect(clampRingtoneRange(0, 30_000, 12_000)).toEqual({ startMs: 0, durationMs: 12_000 });
    expect(clampRingtoneRange(0, 30_000, 3_000)).toEqual({ startMs: 0, durationMs: 3_000 });
    expect(defaultRingtoneRange(214_000, 62_000)).toEqual({ startMs: 62_000, durationMs: 30_000 });
    expect(defaultRingtoneRange(214_000, null)).toEqual({ startMs: 0, durationMs: 30_000 });
  });

  it('YouTube havolasi', () => {
    expect(parseYoutubeId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
});
