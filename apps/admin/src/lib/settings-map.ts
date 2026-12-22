/**
 * Admin forma maydonlari (PlatformSettings) ↔ API `settings` jadvali kalitlari (PUT /admin/settings/:key).
 * API'da hali kaliti yo'q maydonlar `unsupported` ga tushadi — ular yuborilmaydi (UI ogohlantiradi).
 * Pul qiymatlari API'da minor birlikda (tiyin) va foizlar bazis punktlarda (bps).
 */
import type { ApprovalRequest, FourEyesAction, PlatformSettings } from '@zornavo/shared';

export interface SettingChange {
  key: string;
  value: unknown;
}

type Field = keyof PlatformSettings;

const MAP: Partial<Record<Field, (s: PlatformSettings) => SettingChange>> = {
  allFree: (s) => ({ key: 'all_free_mode', value: s.allFree }),
  skipLimitPerHour: (s) => ({ key: 'free_skip_limit_per_hour', value: s.skipLimitPerHour }),
  adFrequencyEveryNTracks: (s) => ({ key: 'ad_frequency_tracks', value: s.adFrequencyEveryNTracks }),
  minPlaySeconds: (s) => ({ key: 'min_play_seconds', value: s.minPlaySeconds }),
  smsProvidersOrder: (s) => ({ key: 'sms_providers_order', value: s.smsProvidersOrder }),
  platformSharePercent: (s) => ({ key: 'platform_share_bps', value: Math.round(s.platformSharePercent * 100) }),
  minPayoutUzs: (s) => ({ key: 'payout_min_amount_minor', value: s.minPayoutUzs * 100 }),
  maintenanceMode: maintenance,
  maintenanceMessage: maintenance,
};

function maintenance(s: PlatformSettings): SettingChange {
  return {
    key: 'maintenance_mode',
    value: { enabled: s.maintenanceMode, ...(s.maintenanceMessage ? { message: { 'uz-Latn': s.maintenanceMessage } } : {}) },
  };
}

/** O'zgargan maydonlardan API so'rovlari ro'yxati (bir kalit bir marta). */
export function toSettingChanges(changed: readonly string[], values: PlatformSettings): { changes: SettingChange[]; unsupported: Field[] } {
  const byKey = new Map<string, SettingChange>();
  const unsupported: Field[] = [];
  for (const f of changed as Field[]) {
    const fn = MAP[f];
    if (!fn) {
      unsupported.push(f);
      continue;
    }
    const c = fn(values);
    byKey.set(c.key, c);
  }
  return { changes: [...byKey.values()], unsupported };
}

/** API `ApprovalView` → panel `ApprovalRequest` (approved/executed → approved, rejected/failed → rejected). */
export function toApprovalRequest(v: Record<string, unknown>): ApprovalRequest {
  const status = String(v.status);
  return {
    id: String(v.id),
    action: v.action as FourEyesAction,
    summary: String(v.summary ?? ''),
    requestedBy: String(v.requestedBy ?? ''),
    requestedAt: String(v.requestedAt ?? ''),
    status: status === 'executed' ? 'approved' : status === 'failed' ? 'rejected' : (status as ApprovalRequest['status']),
    decidedBy: (v.decidedBy as string | null) ?? null,
  };
}

/** PUT /admin/settings/:key javobi: 200 — qo'llandi, 202 — tasdiq kutilmoqda. */
export interface SettingsUpdateResult {
  applied: string[];
  pending: ApprovalRequest[];
}
