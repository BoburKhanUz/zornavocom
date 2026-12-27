/**
 * Xatolarni kuzatish (Sentry SDK; o'z serverimizdagi GlitchTip bilan ham ishlaydi) — sozlama va PII tozalash.
 * DSN bo'sh bo'lsa SDK yuklanmaydi ham (alohida chunk), tarmoq so'rovi yo'q. Tozalash qoidalari:
 * packages/shared/src/contracts/observability.ts (telefon, email, token, cookie/Authorization, so'rov tanasi, IP).
 *
 * Brauzer qiymatlari NEXT_PUBLIC_* (build vaqtida kodga yoziladi) — CSP `connect-src` ham xuddi shu qiymatdan.
 */
import {
  SENTRY_DATA_COLLECTION,
  resolveObservabilityConfig,
  safeUserId,
  scrubBreadcrumb,
  scrubEvent,
  sentryDsnOrigin,
  type ObservabilityConfig,
} from '@zornavo/shared';

/** Brauzer sozlamasi (build vaqtidagi NEXT_PUBLIC_SENTRY_*). null — o'chiq. */
export function clientSentryConfig(): ObservabilityConfig | null {
  return resolveObservabilityConfig(
    {
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
      release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
      sampleRate: process.env.NEXT_PUBLIC_SENTRY_SAMPLE_RATE,
      tracesSampleRate: process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    },
    { environment: process.env.NODE_ENV },
  );
}

/** Server sozlamasi: `SENTRY_DSN` (runtime) ustun, bo'lmasa brauzer DSN'i. null — o'chiq. */
export function serverSentryConfig(
  env: Record<string, string | undefined> = process.env,
): ObservabilityConfig | null {
  return resolveObservabilityConfig(
    {
      dsn: env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN,
      environment: env.SENTRY_ENVIRONMENT || env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
      release: env.SENTRY_RELEASE || env.NEXT_PUBLIC_SENTRY_RELEASE,
      sampleRate: env.SENTRY_SAMPLE_RATE || env.NEXT_PUBLIC_SENTRY_SAMPLE_RATE,
      tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE || env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    },
    { environment: env.NODE_ENV },
  );
}

/** CSP `connect-src` uchun DSN manbasi (brauzer SDK hodisalarni shu manzilga yuboradi). */
export const sentryConnectSrc = (): string | null =>
  sentryDsnOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN);

/** Barcha runtime'lar uchun umumiy `init` parametrlari: PII yuborilmaydi, har hodisa tozalanadi. */
export function sentryBaseOptions(cfg: ObservabilityConfig) {
  return {
    dsn: cfg.dsn,
    environment: cfg.environment,
    release: cfg.release,
    sampleRate: cfg.sampleRate,
    tracesSampleRate: cfg.tracesSampleRate,
    dataCollection: SENTRY_DATA_COLLECTION,
    maxBreadcrumbs: 50,
    beforeSend: <T>(event: T): T => scrubEvent(event),
    beforeSendTransaction: <T>(event: T): T => scrubEvent(event),
    beforeBreadcrumb: <T>(crumb: T): T => scrubBreadcrumb(crumb),
  };
}

type SentryBrowser = typeof import('@sentry/nextjs');
let client: Promise<SentryBrowser | null> | null = null;
let pendingUser: string | null | undefined;

/**
 * Brauzerda bir marta (instrumentation-client.ts). DSN bo'sh — hech narsa yuklanmaydi.
 * `load` — testlar uchun (SDK modulini almashtirish).
 */
export function initClientObservability(
  load: () => Promise<SentryBrowser> = () => import('@sentry/nextjs'),
): Promise<SentryBrowser | null> {
  if (client) return client;
  const cfg = clientSentryConfig();
  if (!cfg) return (client = Promise.resolve(null));
  client = load()
    .then((Sentry) => {
      Sentry.init(sentryBaseOptions(cfg));
      if (pendingUser !== undefined) Sentry.setUser(pendingUser ? { id: pendingUser } : null);
      return Sentry;
    })
    .catch(() => null);
  return client;
}

/** Faqat ichki foydalanuvchi id (UUID); telefon/email hech qachon. null — chiqish. */
export function setObservabilityUser(id: string | null | undefined): void {
  const safe = safeUserId(id) ?? null;
  pendingUser = safe;
  void client?.then((s) => s?.setUser(safe ? { id: safe } : null));
}

/** React xato chegarasi (error.tsx) ushlagan xato. SDK o'chiq bo'lsa — hech narsa. */
export function reportClientError(error: unknown): void {
  void client?.then((s) => s?.captureException(error));
}

/** Faqat testlar uchun. */
export function __resetClientObservability(): void {
  client = null;
  pendingUser = undefined;
}
