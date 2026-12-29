/**
 * Sozlamalar formasi maydonlari: qaysi tabda turadi va foydalanuvchiga qanday nom bilan ko'rsatiladi.
 * Validatsiya xatosi yoki "API'da yo'q" ogohlantirishida xom kalit (`announcement`) emas, shu nomlar chiqadi.
 */
import type { PlatformSettings } from '@zornavo/shared';
import type { AdminKey } from './i18n';

export type SettingsTab = 'playback' | 'sms' | 'locales' | 'access' | 'app' | 'money' | 'oqim';
type Field = keyof PlatformSettings;

export const SETTINGS_FIELDS: Record<Field, { tab: SettingsTab; label: AdminKey }> = {
  allFree: { tab: 'money', label: 'plans.allFree' },
  skipLimitPerHour: { tab: 'playback', label: 'settings.skipLimit' },
  freeShuffleOnly: { tab: 'playback', label: 'settings.shuffleOnly' },
  welcomeTrialDays: { tab: 'playback', label: 'settings.welcomeTrial' },
  adFrequencyEveryNTracks: { tab: 'playback', label: 'settings.adFrequency' },
  videoAdEveryNViews: { tab: 'playback', label: 'settings.videoAdFrequency' },
  videoAdSkippableAfterSec: { tab: 'playback', label: 'settings.videoAdSkip' },
  minPlaySeconds: { tab: 'playback', label: 'settings.minPlay' },
  smsProvidersOrder: { tab: 'sms', label: 'settings.smsOrder' },
  adminStepUp: { tab: 'access', label: 'xOps.stepUp.label' },
  otpTelegramFirst: { tab: 'sms', label: 'xOps.tg.otpFirst' },
  artistWeeklyReport: { tab: 'sms', label: 'xOps.tg.weekly' },
  supportedLocales: { tab: 'locales', label: 'settings.locales' },
  defaultLocale: { tab: 'locales', label: 'settings.defaultLocale' },
  guestAccessWeb: { tab: 'access', label: 'settings.guestAccess.web' },
  guestAccessMobile: { tab: 'access', label: 'settings.guestAccess.mobile' },
  announcement: { tab: 'app', label: 'settings.announcement' },
  maintenanceMode: { tab: 'app', label: 'health.maintenance' },
  maintenanceMessage: { tab: 'app', label: 'settings.maintenanceMessage' },
  appPromo: { tab: 'app', label: 'xAppPromo.title' },
  minAppVersion: { tab: 'app', label: 'flags.minVersion' },
  forceUpdate: { tab: 'app', label: 'flags.forceUpdate' },
  platformSharePercent: { tab: 'money', label: 'settings.share' },
  paymentFeePercents: { tab: 'money', label: 'xShare.fees' },
  revenueTaxMode: { tab: 'money', label: 'xShare.tax' },
  revenueTaxPercent: { tab: 'money', label: 'xShare.taxPercent' },
  minPayoutUzs: { tab: 'money', label: 'settings.minPayout' },
};

const TAB_ORDER: SettingsTab[] = ['playback', 'sms', 'locales', 'access', 'app', 'money', 'oqim'];

/** Xatoli maydonlar (react-hook-form `errors` ning yuqori kalitlari) → birinchi xatoli tab va maydon nomlari (tab tartibida). */
export function settingsErrorSummary(errorFields: readonly string[]): {
  tab: SettingsTab | null;
  labels: AdminKey[];
} {
  const known = errorFields.filter((f): f is Field => f in SETTINGS_FIELDS);
  known.sort(
    (a, b) => TAB_ORDER.indexOf(SETTINGS_FIELDS[a].tab) - TAB_ORDER.indexOf(SETTINGS_FIELDS[b].tab),
  );
  return {
    tab: known[0] ? SETTINGS_FIELDS[known[0]].tab : null,
    labels: known.map((f) => SETTINGS_FIELDS[f].label),
  };
}

/** Birinchi xatoli maydonning to'liq yo'li (fokus uchun): `announcement.text.uz-Latn`. */
export function firstErrorPath(errors: Record<string, unknown>, prefix = ''): string | null {
  for (const [k, v] of Object.entries(errors)) {
    if (!v || typeof v !== 'object') continue;
    const path = prefix ? `${prefix}.${k}` : k;
    if ('message' in v || 'type' in v) return path;
    const nested = firstErrorPath(v as Record<string, unknown>, path);
    if (nested) return nested;
  }
  return null;
}
