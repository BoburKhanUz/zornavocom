/** I-8: Premium sahifasidagi sifat qatori sozlama + yagona kbps jadvalidan, qo'lda yozilgan "320" yo'q. */
import { describe, expect, it } from 'vitest';
import {
  AUDIO_QUALITY_KBPS,
  DEFAULT_PUBLIC_SETTINGS,
  clientPublicSettingsSchema,
} from '@zornavo/shared';
import { premiumQualityFeature } from './paywall-view';
import uz from './messages/uz-Latn.json';
import cy from './messages/uz-Cyrl.json';
import ru from './messages/ru.json';
import en from './messages/en.json';

describe('premiumQualityFeature', () => {
  it('standart (high) → 256 kbit/s; normal → 128; lossless → alohida matn', () => {
    expect(DEFAULT_PUBLIC_SETTINGS.premium_max_quality).toBe('high');
    expect(premiumQualityFeature('high')).toEqual({
      key: 'features.quality',
      params: { kbps: 256 },
    });
    expect(premiumQualityFeature('normal').params.kbps).toBe(128);
    expect(premiumQualityFeature('lossless').key).toBe('features.qualityLossless');
    expect(AUDIO_QUALITY_KBPS.high).toBe(256);
    expect(
      clientPublicSettingsSchema.parse({ premium_max_quality: 'bogus' }).premium_max_quality,
    ).toBe('high');
  });
  it("4 tilda matn {kbps} bilan, '320' yozilmagan", () => {
    for (const m of [uz, cy, ru, en]) {
      const f = (m as unknown as { paywall: { features: Record<string, string> } }).paywall
        .features;
      expect(f.quality).toContain('{kbps}');
      expect(f.quality).not.toContain('320');
      expect(f.qualityLossless).toBeTruthy();
    }
  });
});
