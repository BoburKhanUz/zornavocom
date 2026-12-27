import { describe, expect, it } from 'vitest';
import { assetErrorKey, canApprove, isHttpUrl, placementsFor } from './ad-creatives';

describe('video kreativlar (W34)', () => {
  it('joylashuvlar: video — faqat video_preroll; boshqalarda video_preroll yo‘q', () => {
    expect(placementsFor('video')).toEqual(['video_preroll']);
    for (const f of ['audio', 'banner', 'player_cover'] as const) {
      expect(placementsFor(f)).not.toContain('video_preroll');
      expect(placementsFor(f).length).toBeGreaterThan(0);
    }
  });
  it('tasdiqlash: fayl kerak; video — faqat HLS tayyor bo‘lsa', () => {
    expect(canApprove({ assetId: null, format: 'audio', assetStatus: null })).toBe(false);
    expect(canApprove({ assetId: 'a', format: 'audio', assetStatus: 'uploaded' })).toBe(true);
    expect(canApprove({ assetId: 'a', format: 'video', assetStatus: 'processing' })).toBe(false);
    expect(canApprove({ assetId: 'a', format: 'video', assetStatus: 'failed' })).toBe(false);
    expect(canApprove({ assetId: 'a', format: 'video', assetStatus: 'ready' })).toBe(true);
  });
  it('havola va xato kodlari', () => {
    expect(isHttpUrl('https://example.uz/a?b=1')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('ftp://x')).toBe(false);
    expect(assetErrorKey('AD_VIDEO_TOO_LONG')).toBe('AD_VIDEO_TOO_LONG');
    expect(assetErrorKey('BITRATE_TOO_HIGH')).toBe('generic');
    expect(assetErrorKey(null)).toBe('generic');
  });
});
