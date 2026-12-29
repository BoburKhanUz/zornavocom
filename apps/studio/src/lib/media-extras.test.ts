import { describe, expect, it } from 'vitest';
import { isVideoFileBusy, videoFileNotices } from '@zornavo/shared';
import {
  canReplaceFile,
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

  it("klip faylini almashtirish: faqat yuklangan klip; ko'rib chiqilayotganida yo'q", () => {
    const r = (state: 'processing' | 'in_review' | 'failed') => ({
      state,
      fileName: null,
      error: null,
      requestedAt: '2026-12-01T00:00:00Z',
    });
    const v = { source: 'upload' as const, status: 'published' as const, replacement: null };
    expect(canReplaceFile(v)).toBe(true);
    expect(canReplaceFile({ ...v, status: 'draft' })).toBe(true);
    expect(canReplaceFile({ ...v, replacement: r('failed') })).toBe(true);
    expect(canReplaceFile({ ...v, replacement: r('in_review') })).toBe(false);
    expect(canReplaceFile({ ...v, status: 'in_review' })).toBe(false);
    expect(canReplaceFile({ ...v, status: 'taken_down' })).toBe(false);
    expect(canReplaceFile({ ...v, source: 'youtube' })).toBe(false);
    // yangi fayl tayyor bo'lguncha qoralama yuborilmaydi
    expect(
      canSubmit({ status: 'draft', processing: 'ready', replacement: r('processing') }, 'video'),
    ).toBe(false);
  });

  it('fayl ogohlantirishlari va avtomatik yangilanish', () => {
    expect(videoFileNotices({ status: 'published', processing: 'ready' })).toEqual([]);
    expect(
      videoFileNotices({ status: 'scheduled', processing: 'processing', publishPending: true }),
    ).toEqual(['publishPending']);
    expect(videoFileNotices({ status: 'scheduled', processing: 'failed' })).toEqual([
      'publishBlocked',
    ]);
    expect(videoFileNotices({ status: 'draft', processing: 'failed' })).toEqual([]);
    expect(
      videoFileNotices({
        status: 'published',
        processing: 'ready',
        replacement: { state: 'in_review' },
      }),
    ).toEqual(['replaceInReview']);
    expect(isVideoFileBusy({ processing: 'ready' })).toBe(false);
    expect(isVideoFileBusy({ processing: 'ready', replacement: { state: 'processing' } })).toBe(
      true,
    );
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
