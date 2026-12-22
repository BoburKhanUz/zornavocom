import { describe, expect, it } from 'vitest';
import type { PlatformSettings } from '@zornavo/shared';
import { toApprovalRequest, toSettingChanges } from './settings-map';

const s = {
  allFree: false, skipLimitPerHour: 6, adFrequencyEveryNTracks: 4, minPlaySeconds: 30, smsProvidersOrder: ['eskiz'],
  supportedLocales: ['uz-Latn'], defaultLocale: 'uz-Latn', platformSharePercent: 30.5, minPayoutUzs: 100000,
  maintenanceMode: true, maintenanceMessage: 'Texnik ishlar', minAppVersion: { ios: '1.0.0', android: '1.0.0' }, forceUpdate: false,
  announcement: { enabled: false, text: {}, tone: 'info' },
} as PlatformSettings;

describe('toSettingChanges', () => {
  it("API kalitlariga o'giradi (bps, tiyin), maintenance bir marta", () => {
    const r = toSettingChanges(['skipLimitPerHour', 'platformSharePercent', 'minPayoutUzs', 'maintenanceMode', 'maintenanceMessage', 'smsProvidersOrder'], s);
    expect(r.changes).toEqual([
      { key: 'free_skip_limit_per_hour', value: 6 },
      { key: 'platform_share_bps', value: 3050 },
      { key: 'payout_min_amount_minor', value: 10000000 },
      { key: 'maintenance_mode', value: { enabled: true, message: { 'uz-Latn': 'Texnik ishlar' } } },
      { key: 'sms_providers_order', value: ['eskiz'] },
    ]);
    expect(r.unsupported).toEqual([]);
  });
  it("API'da kaliti yo'q maydonlar yuborilmaydi", () => {
    const r = toSettingChanges(['supportedLocales', 'forceUpdate', 'minPlaySeconds'], s);
    expect(r.changes).toEqual([{ key: 'min_play_seconds', value: 30 }]);
    expect(r.unsupported).toEqual(['supportedLocales', 'forceUpdate']);
  });
});

describe('toApprovalRequest', () => {
  it('executed → approved, failed → rejected', () => {
    const base = { id: 'a', action: 'settings.update', summary: 'x', requestedBy: 'u1', requestedAt: 't', decidedBy: 'u2' };
    expect(toApprovalRequest({ ...base, status: 'executed' }).status).toBe('approved');
    expect(toApprovalRequest({ ...base, status: 'failed' }).status).toBe('rejected');
    expect(toApprovalRequest({ ...base, status: 'pending', decidedBy: null })).toMatchObject({ status: 'pending', decidedBy: null });
  });
});
