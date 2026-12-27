/**
 * Mobil xatolarni kuzatish (@sentry/react-native; o'z serverimizdagi GlitchTip bilan ham ishlaydi).
 * `EXPO_PUBLIC_SENTRY_DSN` bo'sh — SDK moduli umuman bajarilmaydi (native SDK ham ishga tushmaydi), tarmoq so'rovi yo'q.
 * PII tozalash qoidalari umumiy: packages/shared/src/contracts/observability.ts (telefon, email, token, IP, so'rov tanasi).
 * Foydalanuvchidan faqat ichki id (UUID). Skrinshot, view hierarchy va HTTP xato tafsilotlari yuborilmaydi.
 */
import {
  resolveObservabilityConfig,
  safeUserId,
  scrubBreadcrumb,
  scrubEvent,
  scrubText,
  type ObservabilityConfig,
} from '@zornavo/shared';

type SentryRN = typeof import('@sentry/react-native');

export function mobileSentryConfig(
  env: Record<string, string | undefined> = {
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    environment: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT,
    release: process.env.EXPO_PUBLIC_SENTRY_RELEASE,
    sampleRate: process.env.EXPO_PUBLIC_SENTRY_SAMPLE_RATE,
    tracesSampleRate: process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
  },
  appEnv?: string,
): ObservabilityConfig | null {
  return resolveObservabilityConfig(env, { environment: appEnv });
}

/** `Sentry.init` parametrlari (testlanadi). */
export function mobileSentryOptions(cfg: ObservabilityConfig) {
  return {
    dsn: cfg.dsn,
    environment: cfg.environment,
    release: cfg.release,
    sampleRate: cfg.sampleRate,
    tracesSampleRate: cfg.tracesSampleRate,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    reportAccessibilityIdentifier: false,
    enableCaptureFailedRequests: false,
    maxBreadcrumbs: 50,
    beforeSend: <T>(event: T): T => scrubEvent(event),
    beforeSendTransaction: <T>(event: T): T => scrubEvent(event),
    beforeBreadcrumb: <T>(crumb: T): T => scrubBreadcrumb(crumb),
  };
}

let sdk: SentryRN | null = null;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const defaultLoad = (): SentryRN => require('@sentry/react-native') as SentryRN;

/**
 * Ilova boshida bir marta (index.ts). Qaytaradi: SDK yoqildimi. Xato bo'lsa ham ilova ishlashda davom etadi.
 * `load` — testlar uchun.
 */
export function initObservability(
  appEnv?: string,
  load: () => SentryRN = defaultLoad,
  cfg = mobileSentryConfig(undefined, appEnv),
): boolean {
  if (sdk) return true;
  if (!cfg) return false;
  try {
    const Sentry = load();
    Sentry.init(mobileSentryOptions(cfg));
    sdk = Sentry;
    return true;
  } catch {
    return false;
  }
}

/** Faqat ichki foydalanuvchi id (UUID); chiqishda null. */
export function setObservabilityUser(id: string | null | undefined): void {
  const safe = safeUserId(id);
  sdk?.setUser(safe ? { id: safe } : null);
}

/** `logger.error` dan: xabar ham tozalanadi; SDK o'chiq bo'lsa — hech narsa. */
export function reportError(message: string, error?: unknown): void {
  if (!sdk) return;
  const err = error instanceof Error ? error : new Error(scrubText(message));
  sdk.captureException(err, { extra: { message: scrubText(message) } });
}

export const isObservabilityEnabled = () => sdk !== null;

/** Faqat testlar uchun. */
export function __resetObservability(): void {
  sdk = null;
}
