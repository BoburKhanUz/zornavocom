/**
 * "Erta tinglash" (presale) admin API: moderatsiya navbati, xaridlar va qaytarish, sozlamalar
 * (`presale_*` kalitlari — PUT /admin/settings/:key, step-up). Mock rejimda xotiradagi namuna ma'lumotlar.
 */
import {
  type ApprovalRequest,
  isFourEyesSettingKey,
  PRESALE_CHANNELS_ANDROID_APK,
  PRESALE_CHANNELS_ANDROID_PLAY,
  PRESALE_CHANNELS_IOS,
  type PresaleAdminItem,
  type PresalePurchaseAdminItem,
  type PresaleSalesDashboard,
  type PresaleStatus,
  type PresaleStudioView,
} from '@zornavo/shared';
import { adminHttp, getApi, isMockMode } from '../api';
import type { SettingsUpdateResult } from '../settings-map';

export type RefundOutcome = 'refunded' | 'pending' | 'manual_required' | 'skipped';
export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

/** Admin tahrir qiladigan `presale_*` sozlamalari (forma maydoni → API kaliti). */
export const PRESALE_SETTING_KEYS = {
  enabled: 'presale_enabled',
  priceMin: 'presale_price_min',
  priceMax: 'presale_price_max',
  priceDefault: 'presale_price_default',
  windowMin: 'presale_window_min_days',
  windowMax: 'presale_window_max_days',
  previewSeconds: 'presale_preview_seconds',
  commission: 'presale_commission_percent',
  storeFee: 'presale_store_fee_percent',
  payoutHold: 'presale_payout_hold_days',
  payoutHoldApple: 'presale_payout_hold_days_apple',
  payoutHoldGoogle: 'presale_payout_hold_days_google',
  premiumDiscount: 'presale_premium_discount_percent',
  payMoreMax: 'presale_pay_more_max_multiplier',
  autoRefundDelay: 'presale_auto_refund_delay_days',
  channelIos: 'presale_channel_ios',
  channelAndroidPlay: 'presale_channel_android_play',
  channelAndroidApk: 'presale_channel_android_apk',
  velocity: 'presale_velocity_per_hour',
  velocityDevice: 'presale_velocity_per_device_per_hour',
  maxDevices: 'stream_presale_max_devices',
} as const;
export type PresaleSettingField = keyof typeof PRESALE_SETTING_KEYS;

export interface PresaleSettings {
  enabled: boolean;
  priceMin: number;
  priceMax: number;
  priceDefault: number;
  windowMin: number;
  windowMax: number;
  previewSeconds: number;
  commission: number;
  storeFee: number;
  payoutHold: number;
  payoutHoldApple: number;
  payoutHoldGoogle: number;
  premiumDiscount: number;
  payMoreMax: number;
  autoRefundDelay: number;
  channelIos: (typeof PRESALE_CHANNELS_IOS)[number];
  channelAndroidPlay: (typeof PRESALE_CHANNELS_ANDROID_PLAY)[number];
  channelAndroidApk: (typeof PRESALE_CHANNELS_ANDROID_APK)[number];
  velocity: number;
  velocityDevice: number;
  maxDevices: number;
}

/** API registridagi standart qiymatlar bilan bir xil (apps/api/src/presale/presale.settings.ts). */
export const PRESALE_SETTINGS_DEFAULT: PresaleSettings = {
  enabled: false,
  priceMin: 5_000,
  priceMax: 50_000,
  priceDefault: 10_000,
  windowMin: 1,
  windowMax: 30,
  previewSeconds: 30,
  commission: 15,
  storeFee: 30,
  payoutHold: 14,
  payoutHoldApple: 76,
  payoutHoldGoogle: 46,
  premiumDiscount: 0,
  payMoreMax: 10,
  autoRefundDelay: 7,
  channelIos: 'apple_iap',
  channelAndroidPlay: 'google_play',
  channelAndroidApk: 'local',
  velocity: 5,
  velocityDevice: 10,
  maxDevices: 2,
};

/** GET /admin/settings javobidan (`{ key: value }` yoki `{ key: { value } }`) presale sozlamalari. */
export function presaleSettingsFrom(raw: Record<string, unknown>): PresaleSettings {
  const val = (k: string) => {
    const v = raw[k];
    return v && typeof v === 'object' && 'value' in (v as object)
      ? (v as { value: unknown }).value
      : v;
  };
  const out = { ...PRESALE_SETTINGS_DEFAULT } as Record<PresaleSettingField, unknown>;
  for (const [field, key] of Object.entries(PRESALE_SETTING_KEYS) as [
    PresaleSettingField,
    string,
  ][]) {
    const v = val(key);
    if (v !== undefined && typeof v === typeof PRESALE_SETTINGS_DEFAULT[field]) out[field] = v;
  }
  return out as unknown as PresaleSettings;
}

/** Faqat o'zgargan maydonlar → `PUT /admin/settings/:key` so'rovlari. */
export function presaleSettingChanges(
  before: PresaleSettings,
  after: PresaleSettings,
): { key: string; value: unknown }[] {
  return (Object.keys(PRESALE_SETTING_KEYS) as PresaleSettingField[])
    .filter((f) => before[f] !== after[f])
    .map((f) => ({ key: PRESALE_SETTING_KEYS[f], value: after[f] }));
}

/** Formadagi bog'liq qiymatlar (API ham tekshiradi). */
export function presaleSettingsValid(s: PresaleSettings): boolean {
  const ints = [
    s.priceMin,
    s.priceMax,
    s.priceDefault,
    s.windowMin,
    s.windowMax,
    s.previewSeconds,
    s.payoutHold,
    s.payoutHoldApple,
    s.payoutHoldGoogle,
    s.payMoreMax,
    s.autoRefundDelay,
    s.velocity,
    s.velocityDevice,
    s.maxDevices,
  ];
  return (
    ints.every((n) => Number.isInteger(n) && n >= 0) &&
    s.priceMin >= 100 &&
    s.priceMin <= s.priceDefault &&
    s.priceDefault <= s.priceMax &&
    s.windowMin < s.windowMax &&
    s.commission >= 0 &&
    s.commission <= 100 &&
    s.storeFee >= 0 &&
    s.storeFee <= 50 &&
    s.premiumDiscount >= 0 &&
    s.premiumDiscount <= 90 &&
    s.payoutHold <= 120 &&
    s.payoutHoldApple <= 180 &&
    s.payoutHoldGoogle <= 180
  );
}

export interface PresaleAdminApi {
  list(q: { status?: PresaleStatus }): Promise<Paged<PresaleAdminItem>>;
  detail(id: string): Promise<PresaleAdminItem & { dashboard: PresaleSalesDashboard }>;
  decide(
    id: string,
    body: { decision: 'approve' | 'reject'; reason?: string },
  ): Promise<PresaleStudioView>;
  cancel(id: string, reason: string): Promise<PresaleStudioView>;
  purchases(q: { presaleId?: string }): Promise<Paged<PresalePurchaseAdminItem>>;
  refund(purchaseId: string, reason: string): Promise<{ outcome: RefundOutcome }>;
  markRefunded(purchaseId: string): Promise<{ ok: true }>;
  /** Qaytarilgan xaridni tiklash — to'rt ko'z so'rovi (202); boshqa admin tasdiqlagach bajariladi. */
  restore(
    purchaseId: string,
    reason: string,
  ): Promise<{ approvalRequired: true; approvalRequest: ApprovalRequest }>;
  settings(): Promise<PresaleSettings>;
  saveSettings(changes: { key: string; value: unknown }[]): Promise<SettingsUpdateResult>;
}

const real = (): PresaleAdminApi => {
  const c = adminHttp();
  const id = encodeURIComponent;
  return {
    list: (q) =>
      c.get<Paged<PresaleAdminItem>>('/admin/presales', {
        query: { status: q.status, limit: 100 },
      }),
    detail: (pid) => c.get(`/admin/presales/${id(pid)}`),
    decide: (pid, body) => c.post(`/admin/presales/${id(pid)}/decision`, body),
    cancel: (pid, reason) => c.post(`/admin/presales/${id(pid)}/cancel`, { reason }),
    purchases: (q) =>
      c.get<Paged<PresalePurchaseAdminItem>>('/admin/presales/purchases', {
        query: { presaleId: q.presaleId, limit: 100 },
      }),
    refund: (pur, reason) => c.post(`/admin/presales/purchases/${id(pur)}/refund`, { reason }),
    markRefunded: (pur) => c.post(`/admin/presales/purchases/${id(pur)}/mark-refunded`, {}),
    restore: (pur, reason) => c.post(`/admin/presales/purchases/${id(pur)}/restore`, { reason }),
    settings: async () =>
      presaleSettingsFrom(await c.get<Record<string, unknown>>('/admin/settings')),
    saveSettings: (changes) => getApi().updateSettings(changes),
  };
};

const mock = (): PresaleAdminApi => {
  const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));
  const day = 86_400_000;
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const uid = (p: string, n: number) => `00000000-0000-4000-${p}-${String(n).padStart(12, '0')}`;
  const base = (n: number, patch: Partial<PresaleAdminItem>): PresaleAdminItem => ({
    id: uid('9200', n),
    albumId: uid('9300', n),
    albumTitle: 'Reliz',
    artistName: "San'atkor",
    coverUrl: null,
    previewTrackId: null,
    priceUzs: 15_000,
    allowPayMore: true,
    startsAt: at(day),
    premiereAt: at(8 * day),
    status: 'pending_review',
    rightsWarrantyAccepted: true,
    labelApproval: 'not_required',
    labelName: null,
    rejectionReason: null,
    cancelReason: null,
    previewReady: true,
    editable: false,
    submittedAt: at(-3_600_000),
    decidedAt: null,
    createdAt: at(-2 * day),
    updatedAt: at(-3_600_000),
    salesCount: 0,
    grossUzs: 0,
    albumStatus: 'in_review',
    ...patch,
  });
  const items: PresaleAdminItem[] = [
    base(1, {
      albumTitle: 'Yangi tong',
      artistName: 'Shahzoda',
      priceUzs: 15_000,
      submittedAt: at(-2 * 3_600_000),
    }),
    base(2, {
      albumTitle: 'Shamol',
      artistName: 'Nurafshon',
      priceUzs: 12_000,
      labelName: 'Oltin Nota Records',
      labelApproval: 'pending',
      previewReady: false,
      submittedAt: at(-5 * 3_600_000),
    }),
    base(3, {
      albumTitle: 'Samarqand kechalari',
      artistName: 'Ozodbek Nazarbekov',
      status: 'live',
      priceUzs: 20_000,
      startsAt: at(-day),
      premiereAt: at(6 * day),
      salesCount: 642,
      grossUzs: 642 * 20_000,
      albumStatus: 'scheduled',
      decidedAt: at(-2 * day),
    }),
    base(4, {
      albumTitle: 'Ishonch',
      artistName: 'Nurafshon',
      status: 'rejected',
      rejectionReason: 'Huquqlar bo‘yicha hujjat yetarli emas',
      albumStatus: 'processing',
      decidedAt: at(-day),
    }),
  ];
  const purchases: PresalePurchaseAdminItem[] = Array.from({ length: 6 }, (_, i) => ({
    id: uid('9400', i + 1),
    presaleId: items[2]!.id,
    albumTitle: items[2]!.albumTitle,
    userId: uid('9500', i + 1),
    userDisplay: `${['Dilnoza', 'Jasur', 'Madina', 'Sardor', 'Aziza', 'Bekzod'][i]} •••${4100 + i * 37}`,
    amountUzs: i % 3 === 0 ? 40_000 : 20_000,
    payMoreUzs: i % 3 === 0 ? 20_000 : 0,
    provider: (['click', 'payme', 'app_store', 'uzum', 'google_play', 'card'] as const)[i]!,
    status: i === 4 ? 'refunded' : 'paid',
    refundState: i === 4 ? 'refunded' : i === 5 ? 'manual_required' : 'none',
    supporterNumber: i + 1,
    paymentId: i === 2 || i === 4 ? null : uid('9600', i + 1),
    fiscalReceiptStatus: i === 2 || i === 4 ? null : 'sent',
    paidAt: at(-(i + 1) * 3_600_000),
    createdAt: at(-(i + 1) * 3_600_000),
  }));
  let settings: PresaleSettings = { ...PRESALE_SETTINGS_DEFAULT, enabled: true };
  const find = (pid: string) => items.find((x) => x.id === pid)!;
  return {
    list: (q) =>
      wait({
        items: items.filter((x) => !q.status || x.status === q.status).map((x) => ({ ...x })),
        nextCursor: null,
      }),
    detail: (pid) => {
      const p = find(pid);
      return wait({
        ...p,
        dashboard: {
          presaleId: p.id,
          salesCount: p.salesCount,
          grossUzs: p.grossUzs,
          commissionUzs: Math.round(p.grossUzs * 0.15),
          storeFeeUzs: 0,
          netUzs: Math.round(p.grossUzs * 0.85),
          refundedCount: 0,
          refundedUzs: 0,
          payMoreCount: 0,
          payMoreShare: 0,
          avgCheckUzs: p.salesCount ? Math.round(p.grossUzs / p.salesCount) : 0,
          previewListeners: 0,
          conversion: null,
          reminderSubscribers: 0,
          payout: {
            heldUzs: Math.round(p.grossUzs * 0.85),
            availableUzs: 0,
            paidUzs: 0,
            holdDays: 14,
            holdDaysApple: 76,
            holdDaysGoogle: 46,
            nextReleaseAt: null,
          },
          byProvider: [],
          topSupporters: [],
          daily: [],
        },
      });
    },
    decide: (pid, body) => {
      const p = find(pid);
      Object.assign(
        p,
        body.decision === 'approve'
          ? { status: 'approved', decidedAt: at(0) }
          : {
              status: 'rejected',
              rejectionReason: body.reason ?? null,
              decidedAt: at(0),
              editable: true,
            },
      );
      return wait({ ...p });
    },
    cancel: (pid, reason) => {
      const p = find(pid);
      Object.assign(p, { status: 'cancelled', cancelReason: reason });
      return wait({ ...p });
    },
    purchases: (q) =>
      wait({
        items: purchases
          .filter((x) => !q.presaleId || x.presaleId === q.presaleId)
          .map((x) => ({ ...x })),
        nextCursor: null,
      }),
    refund: (pur) => {
      const x = purchases.find((p) => p.id === pur)!;
      if (x.provider === 'app_store' || x.provider === 'google_play') {
        Object.assign(x, { refundState: 'manual_required' });
        return wait({ outcome: 'manual_required' as const });
      }
      Object.assign(x, { status: 'refunded', refundState: 'refunded' });
      return wait({ outcome: 'refunded' as const });
    },
    markRefunded: (pur) => {
      Object.assign(
        purchases.find((p) => p.id === pur)!,
        { status: 'refunded', refundState: 'refunded' },
      );
      return wait({ ok: true as const });
    },
    restore: (pur, reason) =>
      wait({
        approvalRequired: true as const,
        approvalRequest: {
          id: `apr-${pur}`,
          action: 'presale.restore',
          summary: `Erta tinglash xaridini tiklash: ${pur}`,
          entityType: 'presale_purchase',
          entityId: pur,
          requestedBy: 'mock-admin',
          requestedAt: new Date().toISOString(),
          requestReason: reason,
          status: 'pending' as const,
          decidedBy: null,
        },
      }),
    settings: () => wait({ ...settings }),
    saveSettings: (changes) => {
      // API kabi: to'rt ko'z kalitlari (masalan, komissiya) darhol qo'llanmaydi — tasdiq so'roviga tushadi.
      const immediate = changes.filter((c) => !isFourEyesSettingKey(c.key));
      const later = changes.filter((c) => isFourEyesSettingKey(c.key));
      for (const ch of immediate) {
        const field = (
          Object.entries(PRESALE_SETTING_KEYS) as [PresaleSettingField, string][]
        ).find(([, k]) => k === ch.key)?.[0];
        if (field) settings = { ...settings, [field]: ch.value };
      }
      const now = new Date().toISOString();
      const pending = later.map((c, i) => ({
        id: `apr_presale_${Date.now()}_${i}`,
        action: 'settings.update' as const,
        summary: c.key,
        requestedBy: 'me',
        requestedAt: now,
        status: 'pending' as const,
        decidedBy: null,
      }));
      return wait({
        applied: immediate.map((c) => c.key),
        pending,
        pendingKeys: later.map((c) => c.key),
      });
    },
  };
};

let instance: PresaleAdminApi | null = null;
export function presaleAdminApi(): PresaleAdminApi {
  instance ??= isMockMode() ? mock() : real();
  return instance;
}
