import { describe, expect, it } from 'vitest';
import { isFourEyesSettingKey } from '@zornavo/shared';
import {
  PRESALE_SETTINGS_DEFAULT,
  PRESALE_SETTING_KEYS,
  presaleSettingChanges,
  presaleSettingsFrom,
  presaleSettingsValid,
} from './presale';

describe('presale sozlamalari', () => {
  it("GET /admin/settings ikkala shaklini o'qiydi; noto'g'ri tur — standart", () => {
    const s = presaleSettingsFrom({
      presale_enabled: true,
      presale_price_min: { value: 7000 },
      presale_channel_ios: 'local',
      presale_price_max: 'xato',
      stream_presale_max_devices: 3,
    });
    expect(s).toMatchObject({
      enabled: true,
      priceMin: 7000,
      channelIos: 'local',
      priceMax: PRESALE_SETTINGS_DEFAULT.priceMax,
      maxDevices: 3,
    });
  });
  it("faqat o'zgargan maydonlar API kalitlariga", () => {
    const after = {
      ...PRESALE_SETTINGS_DEFAULT,
      commission: 12,
      channelAndroidPlay: 'web_only' as const,
    };
    expect(presaleSettingChanges(PRESALE_SETTINGS_DEFAULT, after)).toEqual([
      { key: 'presale_commission_percent', value: 12 },
      { key: 'presale_channel_android_play', value: 'web_only' },
    ]);
  });
  it("bog'liq qiymatlar tekshiruvi", () => {
    expect(presaleSettingsValid(PRESALE_SETTINGS_DEFAULT)).toBe(true);
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, priceDefault: 60_000 })).toBe(false);
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, windowMin: 30 })).toBe(false);
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, commission: 120 })).toBe(false);
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, priceMin: 4.5 })).toBe(false);
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, payoutHoldApple: 181 })).toBe(false);
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, payoutHoldGoogle: 1.5 })).toBe(
      false,
    );
    expect(presaleSettingsValid({ ...PRESALE_SETTINGS_DEFAULT, payoutHoldGoogle: 180 })).toBe(true);
  });
  it("do'kon hold'lari: standart 76/46 kun, to'rt ko'z kalitlari", () => {
    expect(PRESALE_SETTINGS_DEFAULT).toMatchObject({
      payoutHold: 14,
      payoutHoldApple: 76,
      payoutHoldGoogle: 46,
    });
    const changes = presaleSettingChanges(PRESALE_SETTINGS_DEFAULT, {
      ...PRESALE_SETTINGS_DEFAULT,
      payoutHoldApple: 90,
      payoutHoldGoogle: 60,
    });
    expect(changes).toEqual([
      { key: 'presale_payout_hold_days_apple', value: 90 },
      { key: 'presale_payout_hold_days_google', value: 60 },
    ]);
    for (const c of changes) expect(isFourEyesSettingKey(c.key)).toBe(true);
  });
  it('kalitlar API registri nomlariga mos (presale_* / stream_presale_*)', () => {
    for (const k of Object.values(PRESALE_SETTING_KEYS))
      expect(k).toMatch(/^(presale_|stream_presale_)[a-z_]+$/);
  });
});
