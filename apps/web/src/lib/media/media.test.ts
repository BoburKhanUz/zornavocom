import { describe, expect, it, vi } from 'vitest';
import {
  createViewTracker,
  detectMobileOs,
  recommendedRingtoneFormat,
  safeFileName,
  viewThresholdSec,
} from './media';

describe('mobil OT va rington formati', () => {
  it('UA bo‘yicha aniqlaydi', () => {
    expect(detectMobileOs('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios');
    expect(detectMobileOs('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('android');
    expect(detectMobileOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 5)).toBe('ios');
    expect(detectMobileOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 0)).toBe('other');
    expect(detectMobileOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other');
  });
  it('iPhone — m4r, qolganlar — mp3', () => {
    expect(recommendedRingtoneFormat('ios')).toBe('m4r');
    expect(recommendedRingtoneFormat('android')).toBe('mp3');
    expect(recommendedRingtoneFormat('other')).toBe('mp3');
  });
});

describe('ko‘rish hisobi', () => {
  it('chegarada bir marta xabar beradi, seek hisoblanmaydi', () => {
    const onReach = vi.fn();
    const tr = createViewTracker(10, onReach);
    for (let s = 0; s <= 6; s += 0.25) tr.tick(s);
    tr.tick(60); // oldinga sakrash
    expect(tr.watchedSec).toBeCloseTo(6, 5);
    for (let s = 60.25; s <= 66; s += 0.25) tr.tick(s);
    expect(onReach).toHaveBeenCalledTimes(1);
    expect(onReach).toHaveBeenCalledWith(10);
    for (let s = 66.25; s <= 80; s += 0.25) tr.tick(s);
    expect(onReach).toHaveBeenCalledTimes(1);
    expect(tr.reported).toBe(true);
  });
  it('pauzadan keyingi oraliq qo‘shilmaydi', () => {
    const tr = createViewTracker(100, () => undefined);
    tr.tick(1);
    tr.tick(1.5);
    tr.reset();
    tr.tick(1.9);
    expect(tr.watchedSec).toBeCloseTo(0.5, 5);
  });
  it('chegara: 30 s yoki qisqa videoda yarmi', () => {
    expect(viewThresholdSec(200)).toBe(30);
    expect(viewThresholdSec(40)).toBe(20);
    expect(viewThresholdSec(null)).toBe(30);
    expect(viewThresholdSec(1)).toBe(1);
  });
});

it('fayl nomi tozalanadi', () => {
  expect(safeFileName('a/b:c?.m4r')).toBe('a b c .m4r');
  expect(safeFileName('   ')).toBe('ringtone');
});
