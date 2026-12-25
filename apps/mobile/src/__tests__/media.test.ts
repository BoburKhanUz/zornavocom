import {
  createViewTracker,
  isAllowedEmbedUrl,
  recommendedRingtoneFormat,
  ringtoneShareType,
  safeFileName,
  viewThresholdSec,
} from '@/lib/media';

describe('kliplar va ringtonlar yordamchilari', () => {
  it('iOS — m4r, Android — mp3', () => {
    expect(recommendedRingtoneFormat('ios')).toBe('m4r');
    expect(recommendedRingtoneFormat('android')).toBe('mp3');
    expect(recommendedRingtoneFormat('web')).toBe('mp3');
  });
  it('ulashish turi', () => {
    expect(ringtoneShareType('m4r')).toEqual({ mimeType: 'audio/mp4', UTI: 'com.apple.m4a-audio' });
    expect(ringtoneShareType('mp3').mimeType).toBe('audio/mpeg');
    expect(ringtoneShareType('ogg').mimeType).toBe('audio/ogg');
  });
  it('fayl nomi', () => {
    expect(safeFileName('Yomgʻir: naqarot?.m4r')).toBe('Yomgʻir naqarot .m4r');
    expect(safeFileName('')).toBe('ringtone');
  });
  it('ko‘rish chegarasi va hisob', () => {
    expect(viewThresholdSec(200)).toBe(30);
    expect(viewThresholdSec(20)).toBe(10);
    expect(viewThresholdSec(null)).toBe(30);
    const onReach = jest.fn();
    const tr = createViewTracker(5, onReach);
    for (let s = 0; s <= 3; s += 1) tr.tick(s);
    tr.tick(100); // sakrash
    for (let s = 101; s <= 110; s += 1) tr.tick(s);
    expect(onReach).toHaveBeenCalledTimes(1);
    expect(onReach).toHaveBeenCalledWith(5);
    tr.reset();
    tr.tick(200);
    expect(tr.watchedSec).toBe(13);
  });
  it('faqat youtube-nocookie embed', () => {
    expect(isAllowedEmbedUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1')).toBe(
      true,
    );
    expect(isAllowedEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isAllowedEmbedUrl('https://evil.example/embed/')).toBe(false);
  });
});
