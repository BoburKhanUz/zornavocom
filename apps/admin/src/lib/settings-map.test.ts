import { describe, expect, it } from 'vitest';
import { platformSettingsSchema, type PlatformSettings } from '@zornavo/shared';
import { fromApiSettings, toApprovalRequest, toSettingChanges } from './settings-map';

const s = {
  allFree: false,
  skipLimitPerHour: 6,
  adFrequencyEveryNTracks: 4,
  minPlaySeconds: 30,
  smsProvidersOrder: ['eskiz'],
  supportedLocales: ['uz-Latn'],
  defaultLocale: 'uz-Latn',
  platformSharePercent: 30.5,
  minPayoutUzs: 100000,
  maintenanceMode: true,
  maintenanceMessage: 'Texnik ishlar',
  minAppVersion: { ios: '1.0.0', android: '1.0.0' },
  forceUpdate: false,
  announcement: { enabled: false, text: {}, tone: 'info' },
} as PlatformSettings;

describe('toSettingChanges', () => {
  it("to'lov komissiyasi va soliq: foiz ↔ bps, ikki soliq maydoni bitta kalitga", () => {
    const s = fromApiSettings({
      payment_fees_bps: { click: 200, card: 175 },
      revenue_tax: { mode: 'vat_included', bps: 1200 },
    });
    expect(s.paymentFeePercents).toMatchObject({ click: 2, card: 1.75, payme: 0 });
    expect([s.revenueTaxMode, s.revenueTaxPercent]).toEqual(['vat_included', 12]);
    const { changes, unsupported } = toSettingChanges(
      ['paymentFeePercents', 'revenueTaxMode', 'revenueTaxPercent'],
      s,
    );
    expect(unsupported).toEqual([]);
    expect(changes).toEqual([
      {
        key: 'payment_fees_bps',
        value: { click: 200, payme: 0, uzum: 0, card: 175, app_store: 0, google_play: 0 },
      },
      { key: 'revenue_tax', value: { mode: 'vat_included', bps: 1200 } },
    ]);
  });

  it("API kalitlariga o'giradi (bps, tiyin), maintenance bir marta", () => {
    const r = toSettingChanges(
      [
        'skipLimitPerHour',
        'platformSharePercent',
        'minPayoutUzs',
        'maintenanceMode',
        'maintenanceMessage',
        'smsProvidersOrder',
      ],
      s,
    );
    expect(r.changes).toEqual([
      { key: 'free_skip_limit_per_hour', value: 6 },
      { key: 'platform_share_bps', value: 3050 },
      { key: 'payout_min_amount_minor', value: 10000000 },
      {
        key: 'maintenance_mode',
        value: { enabled: true, message: { 'uz-Latn': 'Texnik ishlar' } },
      },
      { key: 'sms_providers_order', value: ['eskiz'] },
    ]);
    expect(r.unsupported).toEqual([]);
  });
  it('bepul tarif: shuffle cheklovi va xush kelibsiz sinov sozlamalarga yoziladi', () => {
    const r = toSettingChanges(['freeShuffleOnly', 'welcomeTrialDays'], {
      ...s,
      freeShuffleOnly: false,
      welcomeTrialDays: 14,
    });
    expect(r.changes).toEqual([
      { key: 'free_shuffle_only', value: false },
      { key: 'welcome_trial_days', value: 14 },
    ]);
    const back = fromApiSettings({ free_shuffle_only: false, welcome_trial_days: 0 });
    expect(back.freeShuffleOnly).toBe(false);
    expect(back.welcomeTrialDays).toBe(0);
    expect(fromApiSettings({}).skipLimitPerHour).toBe(6);
  });
  it("API'da kaliti yo'q maydonlar yuborilmaydi", () => {
    const r = toSettingChanges(['supportedLocales', 'forceUpdate', 'minPlaySeconds'], s);
    expect(r.changes).toEqual([{ key: 'min_play_seconds', value: 30 }]);
    expect(r.unsupported).toEqual(['supportedLocales', 'forceUpdate']);
  });
});

describe('toApprovalRequest', () => {
  it('executed → approved, failed → rejected', () => {
    const base = {
      id: 'a',
      action: 'settings.update',
      summary: 'x',
      requestedBy: 'u1',
      requestedAt: 't',
      decidedBy: 'u2',
    };
    expect(toApprovalRequest({ ...base, status: 'executed' }).status).toBe('approved');
    expect(toApprovalRequest({ ...base, status: 'failed' }).status).toBe('rejected');
    expect(toApprovalRequest({ ...base, status: 'pending', decidedBy: null })).toMatchObject({
      status: 'pending',
      decidedBy: null,
    });
  });
});

describe('fromApiSettings', () => {
  it("API kalitlarini forma maydonlariga aylantiradi (minor → so'm, bps → %)", () => {
    const s = fromApiSettings({
      all_free_mode: false,
      free_skip_limit_per_hour: 6,
      platform_share_bps: 2500,
      payout_min_amount_minor: 5_000_000,
      maintenance_mode: { enabled: true, message: { 'uz-Latn': 'Texnik ishlar' } },
    });
    expect(s.allFree).toBe(false);
    expect(s.skipLimitPerHour).toBe(6);
    expect(s.platformSharePercent).toBe(25);
    expect(s.minPayoutUzs).toBe(50_000);
    expect(s.maintenanceMode).toBe(true);
    expect(s.maintenanceMessage).toBe('Texnik ishlar');
  });
  it('natija forma sxemasidan o\'tadi (aks holda "Saqlash" jim turib qoladi)', () => {
    expect(platformSettingsSchema.safeParse(fromApiSettings({})).success).toBe(true);
  });
  it("round-trip: toSettingChanges qiymatlari qayta o'qilganda bir xil", () => {
    const s = fromApiSettings({});
    const { changes } = toSettingChanges(['platformSharePercent', 'minPayoutUzs'], s);
    const back = fromApiSettings(Object.fromEntries(changes.map((c) => [c.key, c.value])));
    expect(back.platformSharePercent).toBe(s.platformSharePercent);
    expect(back.minPayoutUzs).toBe(s.minPayoutUzs);
  });
});

describe('video reklama sozlamalari (W34)', () => {
  it('video_ad_every_n_views va video_ad_skippable_after_sec — ikki tomonga', () => {
    const v = { ...s, videoAdEveryNViews: 0, videoAdSkippableAfterSec: 7 };
    expect(toSettingChanges(['videoAdEveryNViews', 'videoAdSkippableAfterSec'], v).changes).toEqual(
      [
        { key: 'video_ad_every_n_views', value: 0 },
        { key: 'video_ad_skippable_after_sec', value: 7 },
      ],
    );
    expect(
      fromApiSettings({ video_ad_every_n_views: 4, video_ad_skippable_after_sec: 10 }),
    ).toMatchObject({ videoAdEveryNViews: 4, videoAdSkippableAfterSec: 10 });
    expect(fromApiSettings({})).toMatchObject({
      videoAdEveryNViews: 3,
      videoAdSkippableAfterSec: 5,
    });
    expect(platformSettingsSchema.safeParse({ ...v, videoAdSkippableAfterSec: 61 }).success).toBe(
      false,
    );
  });
});

describe('mehmonlarga kirish (guest_access_web / guest_access_mobile)', () => {
  it('web va mobil alohida kalitlarga yoziladi', () => {
    expect(
      toSettingChanges(['guestAccessMobile'], {
        ...s,
        guestAccessWeb: true,
        guestAccessMobile: false,
      }).changes,
    ).toEqual([{ key: 'guest_access_mobile', value: false }]);
    expect(
      toSettingChanges(['guestAccessWeb', 'guestAccessMobile'], {
        ...s,
        guestAccessWeb: false,
        guestAccessMobile: true,
      }).changes,
    ).toEqual([
      { key: 'guest_access_web', value: false },
      { key: 'guest_access_mobile', value: true },
    ]);
  });
  it("API'dan o'qish: standart — ochiq; false — yopiq; forma sxemasidan o'tadi", () => {
    expect(fromApiSettings({})).toMatchObject({ guestAccessWeb: true, guestAccessMobile: true });
    expect(fromApiSettings({ guest_access_web: false })).toMatchObject({
      guestAccessWeb: false,
      guestAccessMobile: true,
    });
    expect(fromApiSettings({ guest_access_mobile: false })).toMatchObject({
      guestAccessWeb: true,
      guestAccessMobile: false,
    });
    expect(
      platformSettingsSchema.safeParse(
        fromApiSettings({ guest_access_web: false, guest_access_mobile: false }),
      ).success,
    ).toBe(true);
    // Eski forma qiymati (maydonsiz) — standart true
    expect(
      platformSettingsSchema.parse({
        ...fromApiSettings({}),
        guestAccessWeb: undefined,
        guestAccessMobile: undefined,
      }),
    ).toMatchObject({ guestAccessWeb: true, guestAccessMobile: true });
  });
});

describe('ilovani yuklash taklifi (app_promo)', () => {
  const promo = {
    iosUrl: 'https://apps.apple.com/uz/app/zornavo/id1234567890',
    androidUrl: 'https://play.google.com/store/apps/details?id=com.zornavo.app',
    strip: false,
    sheet: true,
    sheetAfterPlays: 5,
    snoozeDays: 7,
  };
  it('bitta kalitga yoziladi va qayta bir xil o‘qiladi', () => {
    const { changes } = toSettingChanges(['appPromo'], { ...s, appPromo: promo });
    expect(changes).toEqual([{ key: 'app_promo', value: promo }]);
    expect(fromApiSettings({ app_promo: promo }).appPromo).toEqual(promo);
  });
  it('kalit yo‘q yoki buzilgan bo‘lsa — standart (havolasiz)', () => {
    for (const raw of [{}, { app_promo: { iosUrl: 'https://evil.example' } }])
      expect(fromApiSettings(raw).appPromo).toMatchObject({ iosUrl: '', androidUrl: '' });
  });
  it('do‘kondan boshqa havola formadan o‘tmaydi', () => {
    const bad = { ...s, appPromo: { ...promo, androidUrl: 'https://evil.example/app' } };
    expect(platformSettingsSchema.safeParse(bad).success).toBe(false);
  });
});
