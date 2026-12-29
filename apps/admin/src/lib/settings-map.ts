/**
 * Admin forma maydonlari (PlatformSettings) ↔ API `settings` jadvali kalitlari (PUT /admin/settings/:key).
 * API'da hali kaliti yo'q maydonlar `unsupported` ga tushadi — ular yuborilmaydi (UI ogohlantiradi).
 * Pul qiymatlari API'da minor birlikda (tiyin) va foizlar bazis punktlarda (bps).
 */
import {
  APP_PROMO_DEFAULT,
  appPromoSchema,
  PAYMENT_FEE_PROVIDERS,
  REVENUE_TAX_MODES,
  SMS_PROVIDERS,
  type ApprovalRequest,
  type FourEyesAction,
  type PlatformSettings,
} from '@zornavo/shared';

export interface SettingChange {
  key: string;
  value: unknown;
}

type Field = keyof PlatformSettings;

const MAP: Partial<Record<Field, (s: PlatformSettings) => SettingChange>> = {
  allFree: (s) => ({ key: 'all_free_mode', value: s.allFree }),
  skipLimitPerHour: (s) => ({ key: 'free_skip_limit_per_hour', value: s.skipLimitPerHour }),
  freeShuffleOnly: (s) => ({ key: 'free_shuffle_only', value: s.freeShuffleOnly }),
  welcomeTrialDays: (s) => ({ key: 'welcome_trial_days', value: s.welcomeTrialDays }),
  adFrequencyEveryNTracks: (s) => ({
    key: 'ad_frequency_tracks',
    value: s.adFrequencyEveryNTracks,
  }),
  videoAdEveryNViews: (s) => ({ key: 'video_ad_every_n_views', value: s.videoAdEveryNViews }),
  videoAdSkippableAfterSec: (s) => ({
    key: 'video_ad_skippable_after_sec',
    value: s.videoAdSkippableAfterSec,
  }),
  minPlaySeconds: (s) => ({ key: 'min_play_seconds', value: s.minPlaySeconds }),
  smsProvidersOrder: (s) => ({ key: 'sms_providers_order', value: s.smsProvidersOrder }),
  platformSharePercent: (s) => ({
    key: 'platform_share_bps',
    value: Math.round(s.platformSharePercent * 100),
  }),
  paymentFeePercents: (s) => ({
    key: 'payment_fees_bps',
    value: Object.fromEntries(
      PAYMENT_FEE_PROVIDERS.map((p) => [p, Math.round(s.paymentFeePercents[p] * 100)]),
    ),
  }),
  revenueTaxMode: revenueTax,
  revenueTaxPercent: revenueTax,
  minPayoutUzs: (s) => ({ key: 'payout_min_amount_minor', value: s.minPayoutUzs * 100 }),
  guestAccessWeb: (s) => ({ key: 'guest_access_web', value: s.guestAccessWeb }),
  guestAccessMobile: (s) => ({ key: 'guest_access_mobile', value: s.guestAccessMobile }),
  adminStepUp: (s) => ({ key: 'admin_step_up_enabled', value: s.adminStepUp }),
  otpTelegramFirst: (s) => ({ key: 'otp_telegram_first', value: s.otpTelegramFirst }),
  artistWeeklyReport: (s) => ({
    key: 'artist_weekly_report_enabled',
    value: s.artistWeeklyReport,
  }),
  appPromo: (s) => ({ key: 'app_promo', value: s.appPromo }),
  maintenanceMode: maintenance,
  maintenanceMessage: maintenance,
};

function revenueTax(s: PlatformSettings): SettingChange {
  return {
    key: 'revenue_tax',
    value: { mode: s.revenueTaxMode, bps: Math.round(s.revenueTaxPercent * 100) },
  };
}

function maintenance(s: PlatformSettings): SettingChange {
  return {
    key: 'maintenance_mode',
    value: {
      enabled: s.maintenanceMode,
      ...(s.maintenanceMessage ? { message: { 'uz-Latn': s.maintenanceMessage } } : {}),
    },
  };
}

/** O'zgargan maydonlardan API so'rovlari ro'yxati (bir kalit bir marta). */
export function toSettingChanges(
  changed: readonly string[],
  values: PlatformSettings,
): { changes: SettingChange[]; unsupported: Field[] } {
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
    status:
      status === 'executed'
        ? 'approved'
        : status === 'failed'
          ? 'rejected'
          : (status as ApprovalRequest['status']),
    decidedBy: (v.decidedBy as string | null) ?? null,
    ...(v.bootstrap === true ? { bootstrap: true } : {}),
  };
}

/** Tasdiqlangan amalning bir martalik natijasi (xodim 2FA enrolment tokeni — `admins.create`, `staff.mfa_reset`). */
export interface OneTimeEnrolment {
  token: string;
  expiresAt: string;
}

/**
 * Approve javobidagi `result.enrolment` ni ajratib oladi. Token faqat bir marta keladi — UI uni bir martalik
 * dialogda ko'rsatadi va keshga (React Query) yozmaydi.
 */
export function approvalEnrolment(v: Record<string, unknown>): OneTimeEnrolment | null {
  const r = v.result as { enrolment?: { token?: unknown; expiresAt?: unknown } } | undefined;
  const e = r?.enrolment;
  return e && typeof e.token === 'string' && typeof e.expiresAt === 'string'
    ? { token: e.token, expiresAt: e.expiresAt }
    : null;
}

/** PUT /admin/settings/:key javobi: 200 — qo'llandi, 202 — tasdiq kutilmoqda. */
export interface SettingsUpdateResult {
  /** Darhol qo'llangan kalitlar. */
  applied: string[];
  /** Yaratilgan tasdiq so'rovlari (API: to'rt ko'z kaliti boshiga bitta). */
  pending: ApprovalRequest[];
  /** Tasdiq kutayotgan kalitlar (so'rovlar soni bilan bir xil bo'lmasligi mumkin). */
  pendingKeys: string[];
}

/** Forma qiymatlari → API kalitlari (faqat API'da kaliti bor maydonlar). */
export function toApiSettings(s: PlatformSettings): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  for (const fn of Object.values(MAP)) {
    const c = fn!(s);
    raw[c.key] = c.value;
  }
  return raw;
}

/**
 * API kalit o'zgarishlarini forma qiymatlariga qo'llaydi (mock API: darhol qo'llangan yoki tasdiqlangan kalitlar).
 * API'da kaliti yo'q maydonlar (tillar, banner, ilova versiyasi) o'zgarmaydi.
 */
export function applyApiSettingChanges(
  s: PlatformSettings,
  changes: readonly SettingChange[],
): PlatformSettings {
  if (!changes.length) return s;
  const raw = toApiSettings(s);
  for (const c of changes) raw[c.key] = c.value;
  const next = fromApiSettings(raw);
  const out: PlatformSettings = { ...s };
  for (const f of Object.keys(MAP) as Field[]) (out as Record<Field, unknown>)[f] = next[f];
  return out;
}

/**
 * API `GET /admin/settings` (kalit → qiymat) → panel formasi (PlatformSettings). API'da kaliti yo'q maydonlar
 * (supportedLocales, announcement, minAppVersion — ilova versiyasi "Tizim" sahifasida) standart qiymat bilan to'ldiriladi.
 */
export function fromApiSettings(raw: Record<string, unknown>): PlatformSettings {
  const maintenance =
    (raw.maintenance_mode as { enabled?: boolean; message?: Record<string, string> } | undefined) ??
    {};
  const fees = (raw.payment_fees_bps ?? {}) as Record<string, number | undefined>;
  const tax = (raw.revenue_tax ?? {}) as { mode?: string; bps?: number };
  const num = (k: string, d: number) => (typeof raw[k] === 'number' ? (raw[k] as number) : d);
  return {
    allFree: raw.all_free_mode !== false,
    skipLimitPerHour: num('free_skip_limit_per_hour', 6),
    freeShuffleOnly: raw.free_shuffle_only !== false,
    welcomeTrialDays: num('welcome_trial_days', 30),
    adFrequencyEveryNTracks: num('ad_frequency_tracks', 3),
    videoAdEveryNViews: num('video_ad_every_n_views', 3),
    videoAdSkippableAfterSec: num('video_ad_skippable_after_sec', 5),
    minPlaySeconds: num('min_play_seconds', 30),
    smsProvidersOrder: (Array.isArray(raw.sms_providers_order) && raw.sms_providers_order.length
      ? raw.sms_providers_order
      : // Bo'sh — API muhitdagi standart ro'yxatni ishlatadi (hammasi); kaliti yo'q provayder o'tkazib yuboriladi.
        [...SMS_PROVIDERS]) as PlatformSettings['smsProvidersOrder'],
    supportedLocales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    defaultLocale: 'uz-Latn',
    platformSharePercent: num('platform_share_bps', 3000) / 100,
    paymentFeePercents: Object.fromEntries(
      PAYMENT_FEE_PROVIDERS.map((p) => [p, (fees[p] ?? 0) / 100]),
    ) as PlatformSettings['paymentFeePercents'],
    revenueTaxMode: REVENUE_TAX_MODES.find((m) => m === tax.mode) ?? 'none',
    revenueTaxPercent: (tax.bps ?? 0) / 100,
    minPayoutUzs: Math.round(num('payout_min_amount_minor', 10_000_000) / 100),
    maintenanceMode: !!maintenance.enabled,
    maintenanceMessage: maintenance.message?.['uz-Latn'] ?? '',
    guestAccessWeb: raw.guest_access_web !== false,
    guestAccessMobile: raw.guest_access_mobile !== false,
    adminStepUp: raw.admin_step_up_enabled === true,
    otpTelegramFirst: raw.otp_telegram_first !== false,
    artistWeeklyReport: raw.artist_weekly_report_enabled !== false,
    appPromo: appPromoSchema.catch(APP_PROMO_DEFAULT).parse(raw.app_promo),
    minAppVersion: { ios: '0.0.0', android: '0.0.0' },
    forceUpdate: false,
    announcement: { enabled: false, text: {}, tone: 'info' },
  };
}
