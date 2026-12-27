import * as Sentry from '@sentry/node';
import {
  SENTRY_DATA_COLLECTION,
  resolveObservabilityConfig,
  safeUserId,
  scrubBreadcrumb,
  scrubEvent,
  type ObservabilityConfig,
} from '@zornavo/shared';

/**
 * Worker xatolarini kuzatish (Sentry SDK, o'z serverimizdagi GlitchTip bilan ham ishlaydi).
 * `SENTRY_DSN` bo'sh bo'lsa SDK umuman ishga tushmaydi: tarmoq so'rovi yo'q, `reportException` — no-op.
 * Shaxsga doir ma'lumotlar `beforeSend` da tozalanadi (`scrubEvent`, packages/shared/contracts/observability).
 */
let enabled = false;

export function sentryConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): ObservabilityConfig | null {
  return resolveObservabilityConfig(
    {
      dsn: env.SENTRY_DSN,
      environment: env.SENTRY_ENVIRONMENT,
      release: env.SENTRY_RELEASE,
      sampleRate: env.SENTRY_SAMPLE_RATE,
      tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
    },
    { environment: env.NODE_ENV },
  );
}

/** Sentry `init` parametrlari (testlanadi): PII yuborilmaydi, har hodisa tozalanadi. */
export function buildSentryOptions(
  cfg: ObservabilityConfig,
  serverName: string,
): Sentry.NodeOptions {
  const tracing = cfg.tracesSampleRate > 0;
  return {
    dsn: cfg.dsn,
    environment: cfg.environment,
    release: cfg.release,
    serverName,
    sampleRate: cfg.sampleRate,
    tracesSampleRate: cfg.tracesSampleRate,
    dataCollection: SENTRY_DATA_COLLECTION,
    maxBreadcrumbs: 50,
    // Tracing o'chiq bo'lsa — faqat xatolar uchun minimal integratsiyalar (modul instrumentatsiyasi o'rnatilmaydi).
    ...(tracing
      ? {}
      : {
          enableRuntimeChannelInjection: false,
          defaultIntegrations: false as const,
          integrations: [
            Sentry.eventFiltersIntegration(),
            Sentry.functionToStringIntegration(),
            Sentry.linkedErrorsIntegration(),
            Sentry.dedupeIntegration(),
            Sentry.onUncaughtExceptionIntegration(),
            Sentry.onUnhandledRejectionIntegration({ mode: 'warn' }),
            Sentry.nodeContextIntegration(),
          ],
        }),
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
  };
}

/** Jarayon boshida bir marta. Qaytaradi: SDK yoqildimi. */
export function initSentry(
  serverName: string,
  env: NodeJS.ProcessEnv = process.env,
  init: (o: Sentry.NodeOptions) => unknown = Sentry.init,
): boolean {
  const cfg = sentryConfigFromEnv(env);
  if (!cfg) {
    if (env.SENTRY_DSN?.trim())
      console.warn("[zornavo] SENTRY_DSN noto'g'ri — xatolarni kuzatish o'chiq");
    enabled = false;
    return false;
  }
  init(buildSentryOptions(cfg, serverName));
  enabled = true;
  return true;
}

export const isSentryEnabled = () => enabled;

/** Faqat testlar uchun. */
export function __setSentryEnabledForTests(v: boolean): void {
  enabled = v;
}

export interface ReportContext {
  /** Ichki foydalanuvchi UUID — boshqa hech narsa (telefon/email) emas. */
  userId?: unknown;
  tags?: Record<string, string | number | undefined>;
  extra?: Record<string, unknown>;
}

/**
 * Xatoni yuborish. Scope global holatga yozilmaydi (parallel so'rovlar aralashmasin) — kontekst faqat shu hodisaga.
 * SDK o'chiq bo'lsa hech narsa qilmaydi.
 */
export function reportException(
  err: unknown,
  ctx: ReportContext = {},
  capture?: typeof Sentry.captureException,
): void {
  if (!enabled) return;
  const id = safeUserId(ctx.userId);
  const tags = Object.fromEntries(
    Object.entries(ctx.tags ?? {}).filter(([, v]) => v !== undefined),
  ) as Record<string, string | number>;
  (capture ?? Sentry.captureException)(err, {
    ...(id ? { user: { id } } : {}),
    tags,
    extra: ctx.extra,
  });
}

/**
 * BullMQ vazifasi yakuniy xatosi (barcha urinishlar tugadi / qaytarib bo'lmaydigan xato). Faqat navbat, vazifa nomi,
 * id va urinishlar soni — payload (telefon, email, fayl yo'llari bo'lishi mumkin) hech qachon yuborilmaydi.
 */
export function reportJobFailure(
  job: { name: string; queueName: string; id?: string | null; attemptsMade: number },
  err: unknown,
  capture?: typeof Sentry.captureException,
): void {
  reportException(
    err,
    {
      tags: { queue: job.queueName, job: job.name, attempts: job.attemptsMade },
      extra: { jobId: job.id ?? null },
    },
    capture,
  );
}
