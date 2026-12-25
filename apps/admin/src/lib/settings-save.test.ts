import { describe, expect, it } from 'vitest';
import { createTranslator, tPlural, type Messages } from '@zornavo/panel-ui';
import { FOUR_EYES_SETTING_KEYS, platformSettingsSchema } from '@zornavo/shared';
import { uz } from '@/messages/uz';
import { ru } from '@/messages/ru';
import { en } from '@/messages/en';
import { uzCyrl } from '@/messages/uz-Cyrl';
import * as M from './mock-data';
import { applyApiSettingChanges, toApiSettings, toSettingChanges } from './settings-map';
import { firstErrorPath, SETTINGS_FIELDS, settingsErrorSummary } from './settings-fields';

describe("sozlamalarni saqlash: toast matni (so'rovlar va sozlamalar soni)", () => {
  const body = (
    dict: unknown,
    locale: 'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en',
    requests: number,
    settings: number,
  ) => {
    const t = createTranslator(dict as Messages);
    return t('settings.sentForApprovalBody', {
      requests: tPlural(t, locale, 'settings.requestCount', requests),
      settings: tPlural(t, locale, 'settings.settingCount', settings),
    });
  };
  it('bitta so‘rovda 5 ta sozlama — ikkala son ham ko‘rinadi, 4 tilda koʻplik shakli bilan', () => {
    expect(body(uz, 'uz-Latn', 1, 5)).toBe(
      '1 ta soʻrov (5 ta sozlama) boshqa admin tasdiqlagach kuchga kiradi.',
    );
    expect(body(uzCyrl, 'uz-Cyrl', 1, 5)).toBe(
      '1 та сўров (5 та созлама) бошқа админ тасдиқлагач кучга киради.',
    );
    expect(body(ru, 'ru', 1, 5)).toBe(
      'Изменения вступят в силу после подтверждения другим администратором: 1 запрос (5 настроек).',
    );
    expect(body(ru, 'ru', 3, 3)).toBe(
      'Изменения вступят в силу после подтверждения другим администратором: 3 запроса (3 настройки).',
    );
    expect(body(en, 'en', 1, 5)).toBe(
      'Changes take effect once another admin approves: 1 request (5 settings).',
    );
    expect(body(en, 'en', 2, 1)).toBe(
      'Changes take effect once another admin approves: 2 requests (1 setting).',
    );
  });
});

describe("e'lon banneri validatsiyasi", () => {
  const base = M.initialSettings;
  it("o'chiq banner bo'sh matnlar bilan boshqa sozlamalarni saqlashga to'sqinlik qilmaydi", () => {
    expect(
      platformSettingsSchema.safeParse({
        ...base,
        announcement: {
          enabled: false,
          text: { 'uz-Latn': '', 'uz-Cyrl': '', ru: '', en: '' },
          tone: 'info',
        },
      }).success,
    ).toBe(true);
    expect(
      platformSettingsSchema.safeParse({
        ...base,
        announcement: { enabled: false, text: {}, tone: 'info' },
      }).success,
    ).toBe(true);
  });
  it('yoqilgan banner — uz-Latn matni shart, boshqa tillar ixtiyoriy; xato uz-Latn maydoniga bog‘langan', () => {
    const r = platformSettingsSchema.safeParse({
      ...base,
      announcement: { enabled: true, text: { 'uz-Latn': ' ', ru: 'Привет' }, tone: 'info' },
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0]!.path).toEqual(['announcement', 'text', 'uz-Latn']);
    expect(
      platformSettingsSchema.safeParse({
        ...base,
        announcement: { enabled: true, text: { 'uz-Latn': 'Yangilik!', ru: '' }, tone: 'info' },
      }).success,
    ).toBe(true);
  });
  it("xato xulosasi: xom kalit emas — maydon nomi va tab; fokus uchun to'liq yo'l", () => {
    const s = settingsErrorSummary(['minPayoutUzs', 'announcement']);
    expect(s.tab).toBe('app');
    expect(s.labels).toEqual(['settings.announcement', 'settings.minPayout']);
    expect(
      firstErrorPath({ announcement: { text: { 'uz-Latn': { type: 'custom', message: 'X' } } } }),
    ).toBe('announcement.text.uz-Latn');
    const t = createTranslator(uz as unknown as Messages);
    for (const f of Object.values(SETTINGS_FIELDS)) expect(t(f.label)).not.toBe(f.label);
  });
});

describe("mock API: oddiy kalitlar darhol, to'rt ko'z kalitlari tasdiqqa (API bilan bir xil)", () => {
  it('applyApiSettingChanges ↔ toApiSettings', () => {
    const next = applyApiSettingChanges(M.initialSettings, [
      { key: 'min_play_seconds', value: 45 },
      { key: 'payout_min_amount_minor', value: 5_000_000 },
    ]);
    expect(next.minPlaySeconds).toBe(45);
    expect(next.minPayoutUzs).toBe(50_000);
    expect(next.announcement).toEqual(M.initialSettings.announcement);
    expect(toApiSettings(next).min_play_seconds).toBe(45);
  });

  it('updateSettings: min_play_seconds/maintenance darhol qoʻllanadi, skip limiti va ulush — har biri alohida soʻrov; tasdiqlansa qoʻllanadi', async () => {
    const g = globalThis as { document?: { cookie: string } };
    g.document = { cookie: 'zn_mock_session=admin' };
    try {
      const { mockApi } = await import('./mock-api');
      const api = mockApi();
      const v = {
        ...M.initialSettings,
        minPlaySeconds: 40,
        maintenanceMode: true,
        skipLimitPerHour: 8,
        platformSharePercent: 25,
      };
      const { changes } = toSettingChanges(
        ['minPlaySeconds', 'maintenanceMode', 'skipLimitPerHour', 'platformSharePercent'],
        v,
      );
      const r = await api.updateSettings(changes);
      expect(r.applied.sort()).toEqual(['maintenance_mode', 'min_play_seconds']);
      expect(r.pendingKeys.sort()).toEqual(['free_skip_limit_per_hour', 'platform_share_bps']);
      expect(r.pending).toHaveLength(2);
      for (const k of r.pendingKeys)
        expect((FOUR_EYES_SETTING_KEYS as readonly string[]).includes(k)).toBe(true);
      let s = await api.settings();
      expect(s.minPlaySeconds).toBe(40);
      expect(s.maintenanceMode).toBe(true);
      expect(s.skipLimitPerHour).toBe(M.initialSettings.skipLimitPerHour);
      // Ikkinchi admin tasdiqlaydi.
      g.document.cookie = 'zn_mock_session=super_admin';
      await api.decideApproval(
        r.pending.find((p) => p.summary === 'free_skip_limit_per_hour')!.id,
        true,
      );
      await api.decideApproval(
        r.pending.find((p) => p.summary === 'platform_share_bps')!.id,
        false,
      );
      s = await api.settings();
      expect(s.skipLimitPerHour).toBe(8);
      expect(s.platformSharePercent).toBe(M.initialSettings.platformSharePercent);
    } finally {
      delete g.document;
    }
  }, 30_000);
});
